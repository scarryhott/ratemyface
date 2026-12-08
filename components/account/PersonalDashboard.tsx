"use client";

import { useCallback, useEffect, useState } from "react";
import { record, safeRecommendationUrl } from "../../lib/customerProfilePolicy";

type SavedRow = Record<string,unknown>;
type Snapshot = {
  ok: true;
  profile: { found: boolean; preferences: Record<string,unknown>; profile: Record<string,unknown>; updated_at: unknown };
  history: SavedRow[];
  recommendations: SavedRow[];
  comparisons: SavedRow[];
  appearance_plans: SavedRow[];
  appearance_checkins: SavedRow[];
  experiments: SavedRow[];
  experiment_outcomes: SavedRow[];
  credit_history: SavedRow[];
  record_limit: number;
};

function label(value:string) { return value.replace(/[_-]+/g," ").replace(/^\w/,c=>c.toUpperCase()); }
function display(value:unknown):string {
  if(value==null)return "Not specified";
  if(typeof value==="string")return value;
  if(typeof value==="number"||typeof value==="boolean")return String(value);
  return JSON.stringify(value,null,2);
}
function date(value:unknown) {
  if(typeof value!=="string")return "";
  const parsed=new Date(value);
  return Number.isNaN(parsed.getTime())?"":parsed.toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});
}
function FieldDetails({value}:{value:unknown}){
  const entries=Object.entries(record(value));
  if(!entries.length)return null;
  return <details className="personalDetails"><summary>Stored details</summary>
    <dl>{entries.map(([key,val])=><div key={key}><dt>{label(key)}</dt><dd>{display(val)}</dd></div>)}</dl>
  </details>;
}
function SavedList({title,description,rows,empty,heading,render}:{title:string;description:string;rows:SavedRow[];empty:string;heading:(r:SavedRow)=>string;render:(r:SavedRow)=>React.ReactNode}){
  return <section className="personalPanel">
    <div className="personalPanelHeading"><div><h3>{title}</h3><p>{description}</p></div><span>{rows.length}</span></div>
    {rows.length===0?<p className="personalEmpty">{empty}</p>:<div className="personalRows">{rows.map((r,i)=><article key={String(r.id??i)} className="personalRow">
      <div className="personalRowHeading"><strong>{heading(r)}</strong><small>{date(r.created_at??r.updated_at??r.observed_at)}</small></div>
      {render(r)}
    </article>)}</div>}
  </section>;
}
export default function PersonalDashboard({token}:{token:string}){
  const [data,setData]=useState<Snapshot|null>(null);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState("");
  const [prefKey,setPrefKey]=useState("");
  const [prefValue,setPrefValue]=useState("");
  const [structured,setStructured]=useState(false);
  const [consent,setConsent]=useState(false);

  const refresh=useCallback(async(signal?:AbortSignal)=>{
    setLoading(true);setError("");
    try{
      const response=await fetch("/api/account/data",{headers:{Authorization:"Bearer "+token},cache:"no-store",signal});
      const body=await response.json().catch(()=>({}));
      if(!response.ok||!body.ok)throw new Error(response.status===401?"Sign in again to view your data.":"Your saved data could not be loaded. Try refreshing.");
      if(!signal?.aborted)setData(body as Snapshot);
    }catch(cause){if(!signal?.aborted)setError(cause instanceof Error?cause.message:"Unable to load account data.");}
    finally{if(!signal?.aborted)setLoading(false);}
  },[token]);
  useEffect(()=>{const controller=new AbortController();void refresh(controller.signal);return()=>controller.abort();},[refresh]);

  function edit(key:string,value:unknown){
    setPrefKey(key);setStructured(typeof value!=="string");setPrefValue(typeof value==="string"?value:JSON.stringify(value,null,2));setConsent(false);setNotice("");
  }
  async function savePreference(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!consent||!prefKey.trim())return;
    setSaving(true);setError("");setNotice("");
    try{
      let value:unknown=prefValue;
      if(structured){try{value=JSON.parse(prefValue);}catch{throw new Error("Enter valid JSON for a structured value, or choose plain text.");}}
      const response=await fetch("/api/account/data",{method:"PATCH",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({consent_personalization:true,preferences:{[prefKey.trim()]:value}}),cache:"no-store"});
      const body=await response.json().catch(()=>({}));
      if(!response.ok||!body.ok)throw new Error(body.error==="invalid_preferences"?"Use a short preference name and a bounded value.":"The preference could not be saved. Please retry.");
      setNotice("Saved to your shared Rate My Face profile. No credits used.");setConsent(false);
      setPrefKey("");setPrefValue("");setStructured(false);
      await refresh();
    }catch(cause){setError(cause instanceof Error?cause.message:"Unable to save preference.");}
    finally{setSaving(false);}
  }
  function download(){
    if(!data)return;
    const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob);const link=document.createElement("a");
    link.href=url;link.download="rate-my-face-account-snapshot.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const preferences=Object.entries(data?.profile.preferences??{});
  const otherProfile=Object.fromEntries(Object.entries(data?.profile.profile??{}).filter(([key])=>key!=="preferences"));
  return <section className="personalDashboard" aria-label="My personal data">
    <header className="personalDashboardHeader">
      <div><p className="accountKicker">Your account · Your memory</p><h2>My personal data</h2><p>Review what you have saved, correct your preferences, and pick up where you left off. Viewing saved data and correcting preferences use no credits.</p></div>
      <div className="personalButtons"><button type="button" onClick={()=>void refresh()} disabled={loading||saving}>Refresh</button><button type="button" onClick={download} disabled={!data}>Download recent data</button></div>
    </header>
    {error&&<p className="accountError" role="alert">{error}</p>}
    {loading&&<p role="status" className="personalEmpty">Loading your saved account data…</p>}
    {notice&&<p role="status" className="personalNotice">{notice}</p>}
    {data&&<>
      <div className="personalMetrics">
        {[["Profile",data.profile.found?"Saved":"Not yet"],["Recent interactions",data.history.length],["Saved items",data.recommendations.length],["Comparisons",data.comparisons.length]].map(([name,value])=><div key={name}><span>{name}</span><strong>{value}</strong></div>)}
      </div>
      <section className="personalPanel personalProfile">
        <div className="personalPanelHeading"><div><h3>My profile</h3><p>{data.profile.updated_at?"Updated "+date(data.profile.updated_at):"Add preferences you want Rate My Face to remember."}</p></div></div>
        {preferences.length===0?<p className="personalEmpty">No structured preferences saved yet.</p>:<dl className="personalPreferences">{preferences.map(([key,value])=><div key={key}><dt>{label(key)}</dt><dd>{display(value)}</dd><button type="button" onClick={()=>edit(key,value)}>Edit</button></div>)}</dl>}
        <FieldDetails value={otherProfile}/>
        <form className="personalEdit" onSubmit={savePreference}>
          <h4>Add or correct a preference</h4>
          <label htmlFor="pref-key">Preference name</label><input id="pref-key" maxLength={80} placeholder="e.g. preferred hairstyle" value={prefKey} onChange={e=>setPrefKey(e.target.value)} required/>
          <label htmlFor="pref-value">Value</label><textarea id="pref-value" rows={3} maxLength={16000} placeholder="e.g. short sides, textured top" value={prefValue} onChange={e=>setPrefValue(e.target.value)}/>
          <label className="personalCheckbox"><input type="checkbox" checked={structured} onChange={e=>setStructured(e.target.checked)}/> Structured value (JSON)</label>
          <label className="personalCheckbox"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I want Rate My Face to store this preference for future sessions.</label>
          <button type="submit" disabled={!consent||!prefKey.trim()||saving}>{saving?"Saving…":"Save preference"}</button>
        </form>
      </section>
      <div className="personalPanelGrid">
        <SavedList title="My history" description="Saved observations and account-learning events." rows={data.history} empty="No interactions saved. Save an observation in a connected Rate My Face conversation." heading={r=>String(r.summary||label(String(r.kind||"Observation")))} render={r=><FieldDetails value={r.data}/>}/>
        <SavedList title="Saved recommendations" description="Your previously saved products and advice." rows={data.recommendations} empty="No saved recommendations." heading={r=>String(r.title||"Saved recommendation")} render={r=>{const url=safeRecommendationUrl(r.url);return <>{r.feedback!=null&&<p>{display(r.feedback)}</p>}{url&&<a href={url} target="_blank" rel="noopener noreferrer">Open saved link</a>}<FieldDetails value={r.data}/></>;}}/>
        <SavedList title="My comparisons" description="Previously stored appearance comparison results." rows={data.comparisons} empty="No comparisons saved." heading={r=>String(r.summary||"Appearance comparison")} render={r=><FieldDetails value={r.score}/>}/>
        <SavedList title="My appearance plans" description="Goals and progress recorded over time." rows={data.appearance_plans} empty="No appearance plans saved." heading={r=>String(r.goal||"Appearance plan")} render={r=><><p>{display(r.status)} · Day {display(r.day_index)} of {display(r.target_days)}</p>{data.appearance_checkins.filter(c=>String(c.plan_id)===String(r.id)).map(c=><p key={String(c.id)}>{date(c.created_at)} — {display(c.summary)}</p>)}</>}/>
        <SavedList title="My experiments" description="Compare recorded observations without inventing outcomes." rows={data.experiments} empty="No experiments saved." heading={r=>String(r.title||"Personal experiment")} render={r=><><p>{display(r.option_a_label)} / {display(r.option_b_label)} · {display(r.status)}</p>{data.experiment_outcomes.filter(o=>String(o.experiment_id)===String(r.id)).map(o=><p key={String(o.id)}>{display(o.option_key)}: {display(o.score)}{o.note?" — "+display(o.note):""}</p>)}</>}/>
        <SavedList title="Credit history" description="Grants and paid operations from your actual ledger." rows={data.credit_history} empty="No credit transactions yet." heading={r=>(Number(r.delta)>0?"+":"")+display(r.delta)+" credits · "+label(String(r.reason||"Transaction"))} render={r=><p>{r.action?label(String(r.action))+" · ":""}Balance after: {display(r.balance_after)}</p>}/>
      </div>
      <p className="personalLimit">Showing up to {data.record_limit} recent records per category. The download contains this same snapshot, not a complete archive.</p>
    </>}
  </section>;
}
