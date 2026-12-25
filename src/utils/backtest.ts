import type {ForesightScorecard} from "../types";

function day(s:string){
  if(typeof s!=="string"||!/^\d{4}-\d\d-\d\d$/.test(s)||!Number.isFinite(Date.parse(s)))return false;
  return new Date(s).toISOString().slice(0,10)===s;
}
function utc(s:string){
  if(typeof s!=="string"||!day(s.slice(0,10))||!/(Z|[+-]\d\d:\d\d)$/.test(s)||!Number.isFinite(Date.parse(s)))return "";
  return new Date(s).toISOString().slice(0,10);
}
export function backtest(cards:ForesightScorecard[],cutoff:string,asOf:string){
  if(!day(cutoff)||!day(asOf)||cutoff>=asOf||asOf>new Date().toISOString().slice(0,10))
    throw Error("Choose a cutoff before the evaluation date, no later than today UTC.");
  const seen=new Set<string>();
  const excluded:Record<string,number>={};
  const rows=[];
  for(const c of cards){
    if(!c.id||seen.has(c.id))throw Error("Missing or duplicate scorecard ID");
    seen.add(c.id);
    const entered=utc(c.entered_at??c.created_at),created=utc(c.created_at),resolved=utc(c.updated_at);
    const reason=c.pre_registered!==true||c.is_backfill||c.forecast_origin!=="prospective"?"unregistered_or_retrospective":
      !day(c.issued_date)||!day(c.target_date)||!entered||!created||!Number.isFinite(c.forecast_prob)||c.forecast_prob<0||c.forecast_prob>1?"invalid_record":
      c.issued_date>cutoff||entered>cutoff||created>cutoff?"not_available_at_cutoff":
      c.target_date<=cutoff||c.target_date>asOf?"outside_target_window":
      !["resolved_yes","resolved_no"].includes(c.status)?"unresolved_or_ambiguous":
      !resolved||resolved<c.target_date||resolved>asOf?"resolution_outside_window":
      !c.evidence_ref?.trim()&&!/(https?:\/\/\S+|10\.\d{4,9}\/\S+)/i.test(c.resolution_note??"")?"missing_evidence":null;
    if(reason){excluded[reason]=(excluded[reason]??0)+1;continue;}
    const outcome=Number(c.status==="resolved_yes");
    rows.push({id:c.id,issued:c.issued_date,entered,target:c.target_date,resolved,probability:c.forecast_prob,outcome,
      brier:(c.forecast_prob-outcome)**2});
  }
  const mean=rows.length?rows.reduce((sum,r)=>sum+r.brier,0)/rows.length:null;
  return {schema_version:"oasios-backtest-v1",cutoff,asOf,total:cards.length,scored:rows.length,
    mean_brier:mean,reference_probability:0.5,skill_vs_half:mean===null?null:1-mean/0.25,excluded,rows};
}
