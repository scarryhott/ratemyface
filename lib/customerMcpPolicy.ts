import { createHash, randomBytes } from "node:crypto";
export const CUSTOMER_SCOPE = "rmf:account";
export const CHATGPT_CLIENT_ID = "https://chatgpt.com/oauth/client.json";
export const CHATGPT_REDIRECT_URI = "https://chatgpt.com/connector_platform_oauth_redirect";
export const CUSTOMER_MCP_PATH = "/api/customer/mcp";
export const RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource/api/customer/mcp";
export function customerOrigin() { return new URL(process.env.RMF_PUBLIC_ORIGIN || "https://ratemyface.vercel.app").origin; }
export function customerResource(origin = customerOrigin()) { return origin + CUSTOMER_MCP_PATH; }
export function customerAuthorizationMetadata(origin = customerOrigin()) {
  return { issuer: origin, authorization_endpoint: origin + "/api/customer/oauth/authorize",
    token_endpoint: origin + "/api/customer/oauth/token", authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true, token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"], response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"], scopes_supported: [CUSTOMER_SCOPE] };
}
export function customerResourceMetadata(origin = customerOrigin()) {
  return { resource: customerResource(origin), authorization_servers: [origin], scopes_supported: [CUSTOMER_SCOPE] };
}
export function sha256(value: string) { return createHash("sha256").update(value).digest("base64url"); }
export function opaqueToken() { return randomBytes(32).toString("base64url"); }
export function validPkceVerifier(value: string) { return /^[A-Za-z0-9._~-]{43,128}$/.test(value); }
export function validCustomerRequest(q: URLSearchParams, origin = customerOrigin()) {
  return q.get("client_id") === CHATGPT_CLIENT_ID && q.get("redirect_uri") === CHATGPT_REDIRECT_URI &&
    q.get("response_type") === "code" && q.getAll("resource").length === 1 &&
    q.get("resource") === customerResource(origin) && q.get("code_challenge_method") === "S256" &&
    /^[A-Za-z0-9_-]{43}$/.test(q.get("code_challenge") || "") &&
    Boolean(q.get("state")) && (q.get("state") || "").length <= 1024 &&
    (q.get("scope") || CUSTOMER_SCOPE) === CUSTOMER_SCOPE;
}
export function validClientMetadata(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const m = value as Record<string, unknown>;
  return m.client_id === CHATGPT_CLIENT_ID && Array.isArray(m.redirect_uris) &&
    m.redirect_uris.includes(CHATGPT_REDIRECT_URI) && Array.isArray(m.token_endpoint_auth_methods_supported) &&
    m.token_endpoint_auth_methods_supported.includes("none");
}
export function customerTokenRequestValid(form: FormData, origin = customerOrigin()) {
  return form.get("client_id") === CHATGPT_CLIENT_ID && form.getAll("resource").length === 1 &&
    form.get("resource") === customerResource(origin) && !form.has("client_secret") && !form.has("client_assertion");
}
export function customerAuthChallenge(origin = customerOrigin()) {
  return 'Bearer resource_metadata="' + origin + RESOURCE_METADATA_PATH + '", scope="' + CUSTOMER_SCOPE +
    '", error="invalid_token", error_description="Sign in to your Rate My Face account."';
}
export function entitlementDenied(balance: number, cost: number) {
  return { ok: false, error: "credits_required", balance, required_credits: cost,
    message: "This feature is unavailable with your current Rate My Face account entitlement." };
}
