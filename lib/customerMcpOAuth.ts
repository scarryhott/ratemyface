import { db, newSchemaSlot, runOncePerDbClient, withDatabaseTimeout } from "./db";
import { CHATGPT_CLIENT_ID, CHATGPT_REDIRECT_URI, CUSTOMER_SCOPE, customerOrigin, customerResource, opaqueToken, sha256, validClientMetadata, validCustomerRequest, validPkceVerifier } from "./customerMcpPolicy";
const schema = newSchemaSlot();
function ready() {
  return runOncePerDbClient(schema, async () => {
    await db().begin(async (tx) => {
      await tx`create schema if not exists rmf_mcp_private`;
      await tx`revoke all on schema rmf_mcp_private from public, anon, authenticated`;
      await tx`create table if not exists rmf_mcp_private.authorization_requests (
        request_hash text primary key, client_id text not null, redirect_uri text not null,
        resource text not null, scope text not null, state text not null, challenge text not null,
        expires_at timestamptz not null, decided_at timestamptz,
        user_id text, code_hash text unique, code_expires_at timestamptz, consumed_at timestamptz
      )`;
      await tx`create table if not exists rmf_mcp_private.tokens (
        access_hash text primary key, refresh_hash text unique not null, user_id text not null,
        client_id text not null, resource text not null, scope text not null,
        access_expires_at timestamptz not null, refresh_expires_at timestamptz not null, revoked_at timestamptz
      )`;
      await tx`alter table rmf_mcp_private.authorization_requests enable row level security`;
      await tx`alter table rmf_mcp_private.tokens enable row level security`;
      await tx`revoke all on all tables in schema rmf_mcp_private from public, anon, authenticated`;
    });
  });
}
export async function startCustomerAuthorization(q: URLSearchParams) {
  if (!validCustomerRequest(q)) return null;
  const metadata = await fetch(CHATGPT_CLIENT_ID, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000) });
  if (!metadata.ok || !validClientMetadata(await metadata.json())) return null;
  return withDatabaseTimeout(async () => {
    await ready(); const requestId = opaqueToken();
    await db()`insert into rmf_mcp_private.authorization_requests
      (request_hash,client_id,redirect_uri,resource,scope,state,challenge,expires_at)
      values (${sha256(requestId)},${CHATGPT_CLIENT_ID},${CHATGPT_REDIRECT_URI},${customerResource()},
      ${CUSTOMER_SCOPE},${q.get("state")!},${q.get("code_challenge")!},now()+interval '30 minutes')`;
    return requestId;
  });
}
export async function decideCustomerAuthorization(requestId: string, userId: string, allow: boolean) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(requestId)) return null;
  return withDatabaseTimeout(async () => {
    await ready(); const code = opaqueToken();
    const rows = await db()`update rmf_mcp_private.authorization_requests
      set decided_at=now(), user_id=${userId}, code_hash=${allow ? sha256(code) : null}, code_expires_at=now()+interval '5 minutes'
      where request_hash=${sha256(requestId)} and decided_at is null and expires_at>now()
      returning redirect_uri,state`;
    if (!rows.length || rows[0].redirect_uri !== CHATGPT_REDIRECT_URI) return null;
    const redirect = new URL(CHATGPT_REDIRECT_URI);
    redirect.searchParams.set("state", String(rows[0].state)); redirect.searchParams.set("iss", customerOrigin());
    if (allow) redirect.searchParams.set("code", code); else redirect.searchParams.set("error", "access_denied");
    return redirect.toString();
  });
}
function pair(userId: string) {
  return { access_token: opaqueToken(), refresh_token: opaqueToken(), token_type: "Bearer" as const,
    expires_in: 3600, scope: CUSTOMER_SCOPE, userId };
}
export async function exchangeCustomerCode(code: string, verifier: string, redirectUri: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(code) || !validPkceVerifier(verifier) || redirectUri !== CHATGPT_REDIRECT_URI) return null;
  return withDatabaseTimeout(async () => {
    await ready();
    return db().begin(async (tx) => {
      const rows = await tx`update rmf_mcp_private.authorization_requests
        set consumed_at=now()
        where code_hash=${sha256(code)} and challenge=${sha256(verifier)} and client_id=${CHATGPT_CLIENT_ID}
          and redirect_uri=${redirectUri} and resource=${customerResource()} and scope=${CUSTOMER_SCOPE}
          and consumed_at is null and code_expires_at>now() and user_id is not null
          and exists(select 1 from auth.users u where u.id::text=authorization_requests.user_id)
        returning user_id`;
      if (!rows.length) return null;
      const token = pair(String(rows[0].user_id));
      await tx`insert into rmf_mcp_private.tokens (access_hash,refresh_hash,user_id,client_id,resource,scope,access_expires_at,refresh_expires_at)
        values(${sha256(token.access_token)},${sha256(token.refresh_token)},${token.userId},${CHATGPT_CLIENT_ID},
          ${customerResource()},${CUSTOMER_SCOPE},now()+interval '1 hour',now()+interval '30 days')`;
      return token;
    });
  });
}
export async function refreshCustomerToken(refresh: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(refresh)) return null;
  return withDatabaseTimeout(async () => {
    await ready();
    return db().begin(async (tx) => {
      const rows = await tx`update rmf_mcp_private.tokens set revoked_at=now()
        where refresh_hash=${sha256(refresh)} and revoked_at is null and refresh_expires_at>now()
          and client_id=${CHATGPT_CLIENT_ID} and resource=${customerResource()} and scope=${CUSTOMER_SCOPE}
          and exists(select 1 from auth.users u where u.id::text=tokens.user_id) returning user_id`;
      if (!rows.length) return null;
      const token = pair(String(rows[0].user_id));
      await tx`insert into rmf_mcp_private.tokens (access_hash,refresh_hash,user_id,client_id,resource,scope,access_expires_at,refresh_expires_at)
        values(${sha256(token.access_token)},${sha256(token.refresh_token)},${token.userId},${CHATGPT_CLIENT_ID},
          ${customerResource()},${CUSTOMER_SCOPE},now()+interval '1 hour',now()+interval '30 days')`;
      return token;
    });
  });
}
export async function customerForAccessToken(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return withDatabaseTimeout(async () => {
    await ready();
    const rows = await db()`select user_id,access_expires_at from rmf_mcp_private.tokens
      where access_hash=${sha256(token)} and revoked_at is null and access_expires_at>now()
      and client_id=${CHATGPT_CLIENT_ID} and resource=${customerResource()} and scope=${CUSTOMER_SCOPE}
      and exists(select 1 from auth.users u where u.id::text=tokens.user_id)`;
    return rows.length ? { id: String(rows[0].user_id), expiresAt: Math.floor(new Date(rows[0].access_expires_at).getTime()/1000) } : null;
  });
}
