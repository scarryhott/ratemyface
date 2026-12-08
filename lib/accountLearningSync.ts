import { databaseConfigured, db, ensureMemorySchema } from "./db";
import { ensurePersonalNetworkSchema, profile, updateProfile } from "./personalNetwork";
import { hasPreferencePayload } from "./accountLearningShape";
export { hasPreferencePayload, shapePersonalProfilePayload } from "./accountLearningShape";

/** Both storage representations are written atomically by updateProfile. */
export async function syncLegacyContextToPersonal(userId: string, context: Record<string, unknown>) {
  if (!databaseConfigured()) return;
  return updateProfile(userId, { ...context, consent_personalization: true });
}
/** Legacy compatibility: prefer the latest canonical document, never an outdated caller snapshot. */
export async function syncPersonalProfileToLegacy(userId: string, profileDoc: Record<string, unknown>) {
  if (!databaseConfigured()) return;
  await ensurePersonalNetworkSchema();
  await db().begin(async tx => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${"rmf-profile:" + userId}::text, 0))`;
    const rows=await tx`select profile from rmf_personal_profiles where user_id=${userId} limit 1`;
    const doc=(rows[0]?.profile || profileDoc) as Record<string,unknown>;
    const consent=doc.consent_personalization === true;
    await tx`insert into rmf_users(id,consent_personalization,updated_at) values(${userId},${consent},now())
      on conflict(id) do update set consent_personalization=case when ${Object.prototype.hasOwnProperty.call(doc,"consent_personalization")} then excluded.consent_personalization else rmf_users.consent_personalization end,updated_at=now()`;
    await tx`insert into rmf_user_context(user_id,context,updated_at) values(${userId},${tx.json(doc as any)},now())
      on conflict(user_id) do update set context=excluded.context,updated_at=now()`;
  });
}
/** Read only; legacy context is a fallback. Reads do not modify or charge the account. */
export async function readProfileUnified(userId: string) {
  await ensurePersonalNetworkSchema();
  const row=await profile(userId);
  if (hasPreferencePayload(row?.profile)) return row;
  const legacy=await db()`select context,updated_at from rmf_user_context where user_id=${userId} limit 1`;
  return hasPreferencePayload(legacy[0]?.context) ? {profile:legacy[0].context,updated_at:legacy[0].updated_at} : row;
}
export async function readContextUnified(userId: string) {
  const personal=await readProfileUnified(userId);
  const rows=await db()`select consent_personalization,consent_history from rmf_users where id=${userId} limit 1`;
  if (!personal && !rows.length) return {found:false as const,row:null};
  const doc=(personal?.profile||{}) as Record<string,unknown>;
  return {found:true as const,row:{consent_personalization:doc.consent_personalization === true || rows[0]?.consent_personalization === true,
    consent_history:doc.consent_history === true || rows[0]?.consent_history === true,
    context:doc,updated_at:personal?.updated_at||null}};
}

/** Privacy delete: clear both Account Learning stores. */
export async function clearAccountLearningStores(userId: string) {
  await ensureMemorySchema();
  await ensurePersonalNetworkSchema();
  const sql = db();
  await sql`delete from rmf_personal_recommendations where user_id = ${userId}`;
  await sql`delete from rmf_interactions where user_id = ${userId}`;
  try {
    await sql`delete from rmf_compare_jobs where user_id = ${userId}`;
  } catch {
    // Compare tables are optional while the feature stays DISABLED.
  }
  await sql`delete from rmf_users where id = ${userId}`;
  await sql`delete from rmf_personal_profiles where user_id = ${userId}`;
}
