import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { CHATGPT_CLIENT_ID, CHATGPT_REDIRECT_URI, CUSTOMER_SCOPE, customerResource, customerResourceMetadata, customerAuthorizationMetadata, customerTokenRequestValid, validCustomerRequest, sha256, validPkceVerifier, validClientMetadata, entitlementDenied } from "./customerMcpPolicy.ts";
const origin="https://ratemyface.vercel.app";
const verifier="a".repeat(43);
function request() {
  return new URLSearchParams({client_id:CHATGPT_CLIENT_ID,redirect_uri:CHATGPT_REDIRECT_URI,response_type:"code",
    resource:customerResource(origin),scope:CUSTOMER_SCOPE,state:"test-state",code_challenge:sha256(verifier),code_challenge_method:"S256"});
}
describe("customer MCP entitlement boundary",()=>{
  it("requires exact ChatGPT callback, PKCE S256, scope and resource",()=>{
    assert.equal(validCustomerRequest(request(),origin),true);
    for(const [key,value] of [["redirect_uri","https://attacker.invalid"],["client_id","https://attacker.invalid/client.json"],["resource",origin+"/api/mcp"],["code_challenge_method","plain"],["code_challenge","short"],["scope","operator"],["state",""]]){
      const q=request();q.set(key,value);assert.equal(validCustomerRequest(q,origin),false,key);
    }
    const q=request();q.append("resource",customerResource(origin));assert.equal(validCustomerRequest(q,origin),false);
    assert.equal(validPkceVerifier(verifier),true); assert.equal(validPkceVerifier("short"),false);
  });
  it("binds authorization metadata and public client token request",()=>{
    assert.equal(customerAuthorizationMetadata(origin).issuer,origin);
    assert.deepEqual(customerAuthorizationMetadata(origin).code_challenge_methods_supported,["S256"]);
    assert.equal(customerResourceMetadata(origin).resource,customerResource(origin));
    assert.equal(validClientMetadata({client_id:CHATGPT_CLIENT_ID,redirect_uris:[CHATGPT_REDIRECT_URI],token_endpoint_auth_methods_supported:["none","private_key_jwt"]}),true);
    assert.equal(validClientMetadata({client_id:CHATGPT_CLIENT_ID,redirect_uris:["https://attacker.invalid"],token_endpoint_auth_methods_supported:["none"]}),false);
    const f=new FormData();f.set("client_id",CHATGPT_CLIENT_ID);f.set("resource",customerResource(origin));
    assert.equal(customerTokenRequestValid(f,origin),true);
    f.set("resource",origin+"/api/mcp");assert.equal(customerTokenRequestValid(f,origin),false);
  });
  it("returns entitlement failure without checkout prompts",()=>{
    assert.deepEqual(entitlementDenied(0,1),{ok:false,error:"credits_required",balance:0,required_credits:1,message:"This feature is unavailable with your current Rate My Face account entitlement."});
  });
  it("isolates owner controls and uses existing metered actions",()=>{
    const route=readFileSync("app/api/customer/mcp/route.ts","utf8");
    assert.match(route,/runMeteredPersonalIntelligenceAction\(userId,/);
    assert.match(route,/customerForAccessToken\(bearerToken\)/);
    assert.match(route,/response.status === 402/);
    assert.doesNotMatch(route,/RMF_CHATGPT_MCP_USER_ID|RMF_BROWSER_AGENT_SECRET|createCreditCheckout|browser_navigate/);
    const owner=readFileSync("app/api/mcp/route.ts","utf8");
    assert.match(owner,/if\(!expected.trim\(\)\)return false/);
  });
});

describe("billing closure",()=>{
  it("commits balance updates and ledger writes together and only marks Stripe events after fulfillment",()=>{
    const billing=readFileSync("lib/stripeBilling.ts","utf8");
    for(const [start,end] of [["export async function grantCredits","/** Idempotent optional signup grant"],["export async function consumeCredits","export async function getEntitlements"]]){
      const part=billing.slice(billing.indexOf(start),billing.indexOf(end,billing.indexOf(start)));
      assert.match(part,/return db\(\)\.begin/);
      assert.match(part,/pg_advisory_xact_lock/);
      assert.match(part,/credit_reference_conflict/);
      assert.match(part,/insert into rmf_credit_ledger/);
    }
    const hook=readFileSync("app/api/stripe/webhook/route.ts","utf8");
    assert.ok(hook.indexOf("await grantCredits(")<hook.indexOf("await markStripeEventProcessed("));
    assert.match(hook,/stripeEventAlreadyProcessed\(event.id\)/);
  });
});
