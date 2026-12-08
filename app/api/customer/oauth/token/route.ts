import { NextRequest, NextResponse } from "next/server";
import { exchangeCustomerCode, refreshCustomerToken } from "../../../../../lib/customerMcpOAuth";
import { customerTokenRequestValid } from "../../../../../lib/customerMcpPolicy";
import { ensureSignupCreditGrant } from "../../../../../lib/stripeBilling";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store", Pragma: "no-cache" };
function error(code: string, status = 400) { return NextResponse.json({ error: code }, { status, headers }); }
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  if (!form || request.headers.has("authorization") || !customerTokenRequestValid(form)) return error("invalid_client", 401);
  try {
    const grant = form.get("grant_type");
    if (grant !== "authorization_code" && grant !== "refresh_token") return error("unsupported_grant_type");
    const result = grant === "authorization_code"
      ? await exchangeCustomerCode(String(form.get("code") || ""), String(form.get("code_verifier") || ""), String(form.get("redirect_uri") || ""))
      : await refreshCustomerToken(String(form.get("refresh_token") || ""));
    if (!result) return error("invalid_grant");
    const { userId, ...tokens } = result;
    if (grant === "authorization_code") await ensureSignupCreditGrant(userId).catch(() => undefined);
    return NextResponse.json(tokens, { headers });
  } catch { return error("temporarily_unavailable", 503); }
}
