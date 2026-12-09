import { db, isUndefinedTableError, newSchemaSlot, runOncePerDbClient } from "./db";
import { ensureBillingSchema } from "./stripeBilling";
import { mergeProfile } from "./customerProfilePolicy";
import { hasPreferencePayload } from "./accountLearningShape";

const schemaSlot = newSchemaSlot();
export const PERSONAL_ACTION_COST = 1;
export const REPORT_ACTION_COST = 5;

export async function ensurePersonalNetworkSchema() {
  return runOncePerDbClient(schemaSlot, async () => {
    await ensureBillingSchema();
    const sql = db();
    await sql`create table if not exists rmf_personal_profiles (user_id text primary key, profile jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now())`;
    await sql`create table if not exists rmf_interactions (id bigserial primary key, user_id text not null, kind text not null, summary text not null, data jsonb not null default '{}'::jsonb, created_at timestamptz not null default now())`;
    await sql`create table if not exists rmf_personal_recommendations (id bigserial primary key, user_id text not null, item_type text not null default 'product', title text, url text, data jsonb not null default '{}'::jsonb, feedback text, source_interaction_id bigint, created_at timestamptz not null default now(), updated_at timestamptz not null default now())`;
    await sql`create table if not exists rmf_provider_connections (user_id text not null, provider text not null, status text not null default 'planned', scopes text[] not null default '{}', external_subject text, profile_signals jsonb not null default '{}'::jsonb, token_ref text, token_expires_at timestamptz, connected_at timestamptz, revoked_at timestamptz, updated_at timestamptz not null default now(), primary key(user_id, provider))`;
    await sql`alter table rmf_provider_connections add column if not exists token_ref text`;
    await sql`alter table rmf_provider_connections add column if not exists token_expires_at timestamptz`;
    await sql`alter table rmf_provider_connections add column if not exists connected_at timestamptz`;
    await sql`alter table rmf_provider_connections add column if not exists revoked_at timestamptz`;
    await sql`alter table rmf_personal_recommendations add column if not exists source_interaction_id bigint`;
    await sql`create index if not exists rmf_interactions_user_idx on rmf_interactions(user_id, created_at desc)`;
    await sql`create index if not exists rmf_personal_recommendations_user_idx on rmf_personal_recommendations(user_id, created_at desc)`;
    await sql`create index if not exists rmf_personal_recommendations_source_interaction_idx on rmf_personal_recommendations(source_interaction_id)`;
    await sql`create index if not exists rmf_provider_connections_status_idx on rmf_provider_connections(status, updated_at desc)`;
  });
}

async function readOrEnsure<T>(query: () => Promise<T>): Promise<T> {
  try {
    return await query();
  } catch (error) {
    if (!isUndefinedTableError(error)) throw error;
    await ensurePersonalNetworkSchema();
    return query();
  }
}

export async function profile(userId: string) {
  const sql = db();
  return readOrEnsure(async () => {
    const r = await sql`select profile, updated_at from rmf_personal_profiles where user_id=${userId} limit 1`;
    return r[0] || null;
  });
}
/** All account surfaces share this serialized, atomic profile + legacy memory write. */
export async function updateProfile(userId: string, patch: Record<string, unknown>, editSource?: "website" | "customer_mcp") {
  await ensurePersonalNetworkSchema();
  return db().begin(async tx => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${"rmf-profile:" + userId}::text, 0))`;
    const current = await tx`select profile from rmf_personal_profiles where user_id=${userId} limit 1`;
    const legacy = await tx`select context from rmf_user_context where user_id=${userId} limit 1`;
    const base = hasPreferencePayload(current[0]?.profile) ? current[0].profile : (legacy[0]?.context ?? current[0]?.profile ?? {});
    const merged = mergeProfile(base, patch);
    const consent = merged.consent_personalization === true;
    const consentHistory = merged.consent_history === true;
    const result = await tx`insert into rmf_personal_profiles(user_id,profile,updated_at)
      values(${userId},${tx.json(merged as any)},now())
      on conflict(user_id) do update set profile=excluded.profile,updated_at=now()
      returning profile,updated_at`;
    await tx`insert into rmf_users(id,consent_personalization,consent_history,updated_at)
      values(${userId},${consent},${consentHistory},now())
      on conflict(id) do update set
        consent_personalization=case when ${Object.prototype.hasOwnProperty.call(merged,"consent_personalization")} then excluded.consent_personalization else rmf_users.consent_personalization end,
        consent_history=case when ${Object.prototype.hasOwnProperty.call(merged,"consent_history")} then excluded.consent_history else rmf_users.consent_history end,
        updated_at=now()`;
    await tx`insert into rmf_user_context(user_id,context,updated_at)
      values(${userId},${tx.json(merged as any)},now())
      on conflict(user_id) do update set context=excluded.context,updated_at=now()`;
    if (editSource) {
      await tx`insert into rmf_interactions(user_id,kind,summary,data)
        values(${userId},'preference','Updated personal preferences',${tx.json({source:editSource,changed_keys:Object.keys(patch.preferences as object || {})})})`;
    }
    return result[0];
  });
}
export async function saveInteraction(userId:string, kind:string, summary:string, data:Record<string,unknown>) { await ensurePersonalNetworkSchema(); const sql=db(); const r=await sql`insert into rmf_interactions(user_id,kind,summary,data) values(${userId},${kind},${summary},${sql.json(data as any)}) returning id,created_at`; return r[0]; }
export async function history(userId: string, limit=20) {
  const sql = db();
  return readOrEnsure(() =>
    sql`select id,kind,summary,data,created_at from rmf_interactions where user_id=${userId} order by created_at desc limit ${Math.min(Math.max(limit,1),50)}`
  );
}
export async function saveRecommendation(userId:string,input:{item_type?:string,title?:string,url?:string,data?:Record<string,unknown>,source_interaction_id?:number}) {
  await ensurePersonalNetworkSchema();
  const sql=db();
  const sourceId = input.source_interaction_id ?? null;
  const r=await sql`insert into rmf_personal_recommendations(user_id,item_type,title,url,data,source_interaction_id) values(${userId},${input.item_type||'product'},${input.title||null},${input.url||null},${sql.json((input.data||{}) as any)},${sourceId}) returning id,item_type,title,url,data,source_interaction_id,created_at`;
  return r[0];
}
/** Upsert by user+url when a product URL is present; otherwise insert. Links source_interaction_id. */
export async function upsertRecommendationFromInteraction(userId:string,input:{item_type?:string,title?:string,url?:string,data?:Record<string,unknown>,source_interaction_id:number}) {
  await ensurePersonalNetworkSchema();
  const sql=db();
  const url = input.url || null;
  if (url) {
    const existing = await sql`select id from rmf_personal_recommendations where user_id=${userId} and url=${url} order by updated_at desc limit 1`;
    if (existing[0]) {
      const r=await sql`update rmf_personal_recommendations set item_type=${input.item_type||'product'}, title=coalesce(${input.title||null}, title), data=${sql.json((input.data||{}) as any)}, source_interaction_id=${input.source_interaction_id}, updated_at=now() where id=${existing[0].id} and user_id=${userId} returning id,item_type,title,url,data,source_interaction_id,feedback,created_at,updated_at`;
      return r[0];
    }
  }
  return saveRecommendation(userId, input);
}
export async function recommendationFeedback(userId:string,id:number,feedback:string) { await ensurePersonalNetworkSchema(); const sql=db(); const r=await sql`update rmf_personal_recommendations set feedback=${feedback},updated_at=now() where id=${id} and user_id=${userId} returning id,feedback,updated_at`; return r[0]||null; }
export async function savedItems(userId:string,limit=20) {
  const sql = db();
  return readOrEnsure(() =>
    sql`select id,item_type,title,url,data,feedback,source_interaction_id,created_at,updated_at from rmf_personal_recommendations where user_id=${userId} order by created_at desc limit ${Math.min(Math.max(limit,1),50)}`
  );
}
/** Public connection rows — never select token_ref (encrypted secret ref only). */
export async function connections(userId: string) {
  await ensurePersonalNetworkSchema();
  const sql = db();
  return sql`
    select provider, status, scopes, profile_signals, connected_at, revoked_at, updated_at,
      (token_ref is not null) as has_token_ref
    from rmf_provider_connections
    where user_id = ${userId}
    order by provider
  `;
}
