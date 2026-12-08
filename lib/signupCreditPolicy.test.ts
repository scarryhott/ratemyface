import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { configuredSignupCredits, existingGrantMatches } from "./signupCreditPolicy.ts";
describe("one-time trial credits", () => {
  it("defaults to five, keeps an explicit zero, and rejects malformed configuration", () => {
    for (const value of [undefined, "", "100junk", "-1", "1.5", "Infinity", "999999999999999999999"]) assert.equal(configuredSignupCredits(value),5);
    assert.equal(configuredSignupCredits("0"),0);
    assert.equal(configuredSignupCredits("5"),5);
    assert.equal(configuredSignupCredits(" 3 "),3);
  });
  it("preserves existing trial balances without issuing another grant", () => {
    const request = {userId:"a",amount:5,reason:"signup_grant",externalRef:"signup_grant:a"};
    assert.equal(existingGrantMatches(request,{userId:"a",amount:100,reason:"signup_grant"}),true);
    assert.equal(existingGrantMatches(request,{userId:"b",amount:100,reason:"signup_grant"}),false);
    assert.equal(existingGrantMatches(request,{userId:"a",amount:100,reason:"purchase"}),false);
    assert.equal(existingGrantMatches({...request,externalRef:"unexpected"},{userId:"a",amount:100,reason:"signup_grant"}),false);
  });
  it("keeps Stripe checkout idempotency strict", () => {
    const request = {userId:"a",amount:100,reason:"purchase",externalRef:"stripe_checkout:cs_test"};
    assert.equal(existingGrantMatches(request,{userId:"a",amount:100,reason:"purchase"}),true);
    assert.equal(existingGrantMatches(request,{userId:"a",amount:5,reason:"purchase"}),false);
  });
  it("checks the existing grant before writing and exposes live trial size in health", () => {
    const code=readFileSync("lib/stripeBilling.ts","utf8");
    const part=code.slice(code.indexOf("export async function grantCredits"),code.indexOf("/** Idempotent optional signup grant"));
    assert.match(part,/existingGrantMatches/);
    assert.ok(part.indexOf("if (existing.length)") < part.indexOf("insert into rmf_credit_accounts"));
    assert.match(part,/select balance from rmf_credit_accounts/);
    assert.match(readFileSync("app/api/health/route.ts","utf8"),/signup_bootstrap_credits: signupCredits\(\)/);
  });
});
