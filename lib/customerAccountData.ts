import { db, withDatabaseTimeout } from "./db";
import { readProfileUnified, shapePersonalProfilePayload } from "./accountLearningSync";
import { history, savedItems, updateProfile } from "./personalNetwork";
import { validatePreferenceEdit } from "./customerProfilePolicy";

/** Account-data access is free and has no credit ledger side effects. All inputs use authenticated identity. */
export async function readCustomerProfile(userId: string) {
  return withDatabaseTimeout(async()=>shapePersonalProfilePayload(await readProfileUnified(userId)));
}
export async function saveCustomerPreferences(userId: string, body: unknown, source: "website" | "customer_mcp") {
  const checked=validatePreferenceEdit(body);
  if(!checked.ok) return checked;
  const updated=await withDatabaseTimeout(()=>updateProfile(userId,{preferences:checked.preferences,consent_personalization:true},source));
  return {ok:true as const, profile:shapePersonalProfilePayload(updated), credits_charged:0};
}
export async function readCustomerHistory(userId: string, limit=20) {
  return withDatabaseTimeout(async()=>({history:await history(userId,limit),recommendations:await savedItems(userId,limit)}));
}
/** A bounded owner-only snapshot of persisted data, not new analysis and not a complete historical export. */
export async function readCustomerAccountData(userId: string) {
  return withDatabaseTimeout(async()=>{
    const profile=shapePersonalProfilePayload(await readProfileUnified(userId));
    const rows=await db()`select jsonb_build_object(
      'history',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id desc) from
        (select id,kind,summary,data,created_at from rmf_interactions where user_id=${userId} order by created_at desc,id desc limit 50)t),'[]'::jsonb),
      'recommendations',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id desc) from
        (select id,item_type,title,url,feedback,data,created_at from rmf_personal_recommendations where user_id=${userId} order by created_at desc,id desc limit 50)t),'[]'::jsonb),
      'comparisons',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id desc) from
        (select id,summary,score,created_at from rmf_compare_results where user_id=${userId} order by created_at desc,id desc limit 50)t),'[]'::jsonb),
      'appearance_plans',coalesce((select jsonb_agg(to_jsonb(t) order by t.updated_at desc,t.id desc) from
        (select id,goal,status,day_index,target_days,updated_at,created_at from rmf_appearance_plans where user_id=${userId} order by updated_at desc,id desc limit 50)t),'[]'::jsonb),
      'appearance_checkins',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id desc) from
        (select id,plan_id,day_index,summary,created_at from rmf_appearance_checkins where user_id=${userId} order by created_at desc,id desc limit 50)t),'[]'::jsonb),
      'experiments',coalesce((select jsonb_agg(to_jsonb(t) order by t.updated_at desc,t.id desc) from
        (select id,title,option_a_label,option_b_label,metric_label,status,updated_at from rmf_personal_experiments where user_id=${userId} order by updated_at desc,id desc limit 50)t),'[]'::jsonb),
      'experiment_outcomes',coalesce((select jsonb_agg(to_jsonb(t) order by t.observed_at desc,t.id desc) from
        (select id,experiment_id,option_key,score,note,observed_at from rmf_personal_experiment_outcomes where user_id=${userId} order by observed_at desc,id desc limit 50)t),'[]'::jsonb),
      'credit_history',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id desc) from
        (select id,delta,balance_after,reason,action,created_at from rmf_credit_ledger where user_id=${userId} order by created_at desc,id desc limit 50)t),'[]'::jsonb)
    ) as snapshot`;
    return {ok:true as const, profile, ...rows[0].snapshot, record_limit:50, credits_charged:0};
  });
}
