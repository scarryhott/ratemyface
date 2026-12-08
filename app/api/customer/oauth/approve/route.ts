import { NextRequest, NextResponse } from "next/server";
import { currentSupabaseUser } from "../../../../../lib/supabaseAuth";
import { decideCustomerAuthorization } from "../../../../../lib/customerMcpOAuth";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.request_id !== "string" || (body.decision !== "allow" && body.decision !== "deny")) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  try {
    const user = await currentSupabaseUser(request);
    if (!user) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
    const redirect = await decideCustomerAuthorization(body.request_id, user.id, body.decision === "allow");
    if (!redirect) return NextResponse.json({ error: "invalid_or_expired_request" }, { status: 400 });
    return NextResponse.json({ ok: true, redirect_url: redirect }, { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "temporarily_unavailable" }, { status: 503 }); }
}
