import { customerAuthorizationMetadata } from "../../../lib/customerMcpPolicy";
export const runtime = "nodejs";
export function GET() { return Response.json(customerAuthorizationMetadata(), { headers: { "Cache-Control": "no-store" } }); }
