import { NextRequest, NextResponse } from "next/server";
import { startCustomerAuthorization } from "../../../../../lib/customerMcpOAuth";
import { customerOrigin, validCustomerRequest } from "../../../../../lib/customerMcpPolicy";
export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  if (!validCustomerRequest(request.nextUrl.searchParams)) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  try {
    const id = await startCustomerAuthorization(request.nextUrl.searchParams);
    if (!id) return NextResponse.json({ error: "invalid_client" }, { status: 400 });
    const destination = new URL("/oauth/consent", customerOrigin());
    destination.searchParams.set("mcp_request", id);
    return NextResponse.redirect(destination, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch { return NextResponse.json({ error: "temporarily_unavailable" }, { status: 503 }); }
}
