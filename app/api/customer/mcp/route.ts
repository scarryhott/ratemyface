import { createMcpHandler, withMcpAuth } from "mcp-handler";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { z } from "zod";
import { askMyHistory, getProductLearning, getSocialOutcomeIntelligence, readReferenceComparisons, readPersonalAgentRuns } from "../../../../lib/personalIntelligence";
import { runMeteredPersonalIntelligenceAction } from "../../../../lib/personalIntelligenceRoute";
import { PERSONAL_INTELLIGENCE_ACTION_COST } from "../../../../lib/personalIntelligenceEvidence";
import { customerForAccessToken } from "../../../../lib/customerMcpOAuth";
import { CHATGPT_CLIENT_ID, CUSTOMER_SCOPE, RESOURCE_METADATA_PATH, customerAuthChallenge, entitlementDenied } from "../../../../lib/customerMcpPolicy";
import { getEntitlements } from "../../../../lib/stripeBilling";
import { readCustomerProfile, readCustomerHistory, saveCustomerPreferences } from "../../../../lib/customerAccountData";
import { saveInteraction } from "../../../../lib/personalNetwork";
import { databaseConfigured, withDatabaseTimeout } from "../../../../lib/db";
export const runtime = "nodejs";
export const maxDuration = 60;
const out = (x: Record<string, unknown>, isError = false) => ({ content: [{ type: "text" as const, text: JSON.stringify(x) }], structuredContent: x, isError });
const authRequired = () => ({ ...out({ ok: false, error: "oauth_required", message: "Sign in to your Rate My Face account." }, true),
  _meta: { "mcp/www_authenticate": [customerAuthChallenge()] } });
const security = { securitySchemes: [{ type: "oauth2", scopes: [CUSTOMER_SCOPE] }] };
const readAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const paidAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
function authenticatedUser(auth?: AuthInfo) {
  const id = auth?.extra?.userId;
  return auth?.scopes.includes(CUSTOMER_SCOPE) && typeof id === "string" && id.length > 0 ? id : null;
}
async function metered(auth: AuthInfo | undefined, action: string, work: (userId: string) => Promise<unknown>) {
  const userId = authenticatedUser(auth);
  if (!userId) return authRequired();
  try {
    const response = await runMeteredPersonalIntelligenceAction(userId, "customer_mcp:" + action, async () => ({
      body: { ok: true, result: await work(userId) }
    }));
    const body = await response.json();
    if (response.status === 402) return out(entitlementDenied(Number(body.balance || 0), PERSONAL_INTELLIGENCE_ACTION_COST), true);
    if (!response.ok) return out({ ok: false, error: body.error || "service_unavailable" }, true);
    return out({ ok: true, result: body.result, credits_charged: body.credits_charged, credits_remaining: body.credits_remaining });
  } catch { return out({ ok: false, error: "service_unavailable" }, true); }
}
const handler = createMcpHandler(server => {
  server.registerTool("get_credit_entitlements", {
    title: "Check Rate My Face Entitlements", description: "Check the signed-in user's existing account entitlements and credit balance. Does not purchase or grant credits.",
    inputSchema: {}, annotations: readAnnotations, _meta: security
  }, async (_args, extra) => {
    const userId = authenticatedUser(extra.authInfo);
    if (!userId) return authRequired();
    if (!databaseConfigured()) return out({ ok: false, error: "service_unavailable" }, true);
    try { const entitlements = await withDatabaseTimeout(() => getEntitlements(userId));
      return out({ ok: true, ...entitlements, required_credits_per_personal_action: PERSONAL_INTELLIGENCE_ACTION_COST });
    } catch { return out({ ok: false, error: "service_unavailable" }, true); }
  });
  server.registerTool("get_personal_profile", {
    title:"Read Your Saved Profile", description:"Retrieve the signed-in user's saved Rate My Face preferences across chats. Existing data is free to view. Do not invent preferences if found is false.",
    inputSchema:{}, annotations:readAnnotations, _meta:security
  },async(_args,extra)=>{
    const userId=authenticatedUser(extra.authInfo); if(!userId)return authRequired();
    try{return out({ok:true,...await readCustomerProfile(userId),credits_charged:0});}
    catch{return out({ok:false,error:"service_unavailable"},true);}
  });
  server.registerTool("get_saved_personal_history", {
    title:"Read Saved History and Recommendations", description:"Retrieve the signed-in user's saved history and recommendations. Does not create analysis or consume credits.",
    inputSchema:{limit:z.number().int().min(1).max(50).optional()}, annotations:readAnnotations, _meta:security
  },async({limit},extra)=>{
    const userId=authenticatedUser(extra.authInfo); if(!userId)return authRequired();
    try{return out({ok:true,...await readCustomerHistory(userId,limit||20),credits_charged:0});}
    catch{return out({ok:false,error:"service_unavailable"},true);}
  });
  server.registerTool("update_personal_preferences", {
    title:"Save Your Personal Preferences", description:"Save or correct explicitly requested preferences across future chats and the website. Requires the user's express consent. Does not generate new analysis or spend credits.",
    inputSchema:{consent_personalization:z.literal(true),preferences:z.record(z.unknown())}, annotations:paidAnnotations, _meta:security
  },async(args,extra)=>{
    const userId=authenticatedUser(extra.authInfo); if(!userId)return authRequired();
    try{const result=await saveCustomerPreferences(userId,args,"customer_mcp");return out(result,!result.ok);}
    catch{return out({ok:false,error:"service_unavailable"},true);}
  });
  server.registerTool("save_personal_observation", {
    title:"Save Your Analysis Observation", description:"Save a user-approved text summary of an already completed appearance analysis or observation to the customer's history. Costs one existing credit. No raw image, new analysis, or medical claim.",
    inputSchema:{consent_history:z.literal(true),kind:z.enum(["analysis","observation"]),summary:z.string().trim().min(1).max(1000)}, annotations:paidAnnotations, _meta:security
  },async({kind,summary},extra)=>metered(extra.authInfo,"save_observation",id=>saveInteraction(id,kind,summary,{source:"customer_mcp",consent_history:true})));
  server.registerTool("personal_ask_history", {
    title: "Ask Your Personal History", description: "Read your own stored Rate My Face history. Uses one existing account credit.",
    inputSchema: { question: z.string().trim().min(1).max(500), limit: z.number().int().min(1).max(12).optional() },
    annotations: paidAnnotations, _meta: security
  }, async ({question,limit},extra) => metered(extra.authInfo,"history",id=>askMyHistory(id,question,limit||8)));
  server.registerTool("personal_product_learning", {
    title: "Read Your Product Outcome Learning", description: "Read your own recorded product outcome evidence. Uses one existing account credit.",
    inputSchema: {}, annotations: paidAnnotations, _meta: security
  }, async (_args,extra) => metered(extra.authInfo,"product_learning",getProductLearning));
  server.registerTool("personal_social_outcomes", {
    title: "Read Your Social Outcome Intelligence", description: "Read your own recorded or authorized social evidence. Uses one existing account credit.",
    inputSchema: {}, annotations: paidAnnotations, _meta: security
  }, async (_args,extra) => metered(extra.authInfo,"social_outcomes",getSocialOutcomeIntelligence));
  server.registerTool("personal_reference_comparisons", {
    title: "Read Your Reference Comparisons", description: "Read your own saved reference comparisons. Uses one existing account credit.",
    inputSchema: { comparison_id: z.number().int().positive().optional(), limit: z.number().int().min(1).max(50).optional() },
    annotations: paidAnnotations, _meta: security
  }, async ({comparison_id,limit},extra) => metered(extra.authInfo,"reference_comparisons",id=>readReferenceComparisons(id,{comparison_id,limit})));
  server.registerTool("personal_agent_status", {
    title: "Read Your Personal Agent Receipts", description: "Read your own agent receipts without approving or executing writes. Uses one existing account credit.",
    inputSchema: { run_id: z.number().int().positive().optional(), limit: z.number().int().min(1).max(50).optional() },
    annotations: paidAnnotations, _meta: security
  }, async ({run_id,limit},extra) => metered(extra.authInfo,"agent_receipts",id=>readPersonalAgentRuns(id,{run_id,limit})));
},{},{basePath:"/api/customer",maxDuration:60,verboseLogs:false});
const authHandler = withMcpAuth(handler, async (_request, bearerToken): Promise<AuthInfo | undefined> => {
  if (!bearerToken || !databaseConfigured()) return undefined;
  try {
    const user = await customerForAccessToken(bearerToken);
    return user ? { token: bearerToken, clientId: CHATGPT_CLIENT_ID, scopes: [CUSTOMER_SCOPE], expiresAt: user.expiresAt, extra: { userId: user.id } } : undefined;
  } catch { return undefined; }
}, { required:false, resourceMetadataPath: RESOURCE_METADATA_PATH });
export { authHandler as GET, authHandler as POST, authHandler as DELETE };
