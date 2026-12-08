import assert from "node:assert/strict";
import {describe,it} from "node:test";
import {readFileSync} from "node:fs";
import {mergeProfile,validatePreferenceEdit,safeRecommendationUrl} from "./customerProfilePolicy.ts";
describe("shared customer account data",()=>{
  it("merges preferences from later sessions without deleting unedited fields",()=>{
    const previous={preferences:{look:"natural",hair:"short"},consent_personalization:true,notes:"old"};
    assert.deepEqual(mergeProfile(previous,{preferences:{hair:"long",style:"minimal"}}),
      {preferences:{look:"natural",hair:"long",style:"minimal"},consent_personalization:true,notes:"old"});
    assert.equal(previous.preferences.hair,"short");
  });
  it("requires explicit consent and bounded preferences",()=>{
    assert.equal(validatePreferenceEdit({preferences:{look:"natural"}}).ok,false);
    assert.equal(validatePreferenceEdit({consent_personalization:true,preferences:{look:"natural"}}).ok,true);
    assert.equal(validatePreferenceEdit({consent_personalization:true,preferences:{}}).ok,false);
    assert.equal(validatePreferenceEdit({consent_personalization:true,preferences:{user_id:"someone else"}}).ok,false);
    assert.equal(validatePreferenceEdit(JSON.parse('{"consent_personalization":true,"preferences":{"__proto__":{"x":1}}}')).ok,false);
    assert.equal(validatePreferenceEdit({consent_personalization:true,preferences:{image:"data:image/png;base64,abc"}}).ok,false);
    assert.equal(validatePreferenceEdit({consent_personalization:true,preferences:{x:"a".repeat(2001)}}).ok,false);
  });
  it("does not make arbitrary stored recommendation protocols clickable",()=>{
    assert.equal(safeRecommendationUrl("javascript:alert(1)"),null);
    assert.equal(safeRecommendationUrl("https://example.com/item"),"https://example.com/item");
    assert.equal(safeRecommendationUrl("https://user:password@example.com/"),null);
  });
  it("uses the same persisted profile and excludes billing mutations from direct access",()=>{
    const api=readFileSync("app/api/account/data/route.ts","utf8");
    assert.match(api,/currentSupabaseUser\(request\)/);
    assert.match(api,/readCustomerAccountData\(user.id\)/);
    assert.match(api,/saveCustomerPreferences\(user.id,body,"website"\)/);
    assert.match(api,/private, no-store/);
    const service=readFileSync("lib/customerAccountData.ts","utf8");
    assert.match(service,/readProfileUnified\(userId\)/);
    assert.match(service,/updateProfile\(userId/);
    assert.doesNotMatch(service,/consumeCredits|grantCredits|token_ref|stripe_customer_id/);
    assert.match(service,/credits_charged:0/);
    assert.equal((service.match(/where user_id=\$\{userId\}/g)||[]).length,8);
    const network=readFileSync("lib/personalNetwork.ts","utf8");
    const writer=network.slice(network.indexOf("export async function updateProfile"),network.indexOf("export async function saveInteraction"));
    assert.match(writer,/db\(\)\.begin/);
    assert.match(writer,/pg_advisory_xact_lock/);
    assert.match(writer,/insert into rmf_personal_profiles/);
    assert.match(writer,/insert into rmf_user_context/);
    assert.match(writer,/mergeProfile\(base, patch\)/);
    const mcp=readFileSync("app/api/customer/mcp/route.ts","utf8");
    assert.match(mcp,/get_personal_profile/);
    assert.match(mcp,/get_saved_personal_history/);
    assert.match(mcp,/saveCustomerPreferences\(userId,args,"customer_mcp"\)/);
    assert.match(mcp,/consent_history:z.literal\(true\)/);
    const web=readFileSync("app/account/page.tsx","utf8");
    assert.match(web,/key=\{session.user.id\}/);
    assert.match(web,/PersonalDashboard/);
  });
});
