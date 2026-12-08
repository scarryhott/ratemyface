import { customerResourceMetadata } from "../../../../../../lib/customerMcpPolicy";
export const runtime = "nodejs";
export function GET() { return Response.json(customerResourceMetadata(), { headers: { "Cache-Control": "no-store" } }); }
