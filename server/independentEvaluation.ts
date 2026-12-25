import {evaluateBenchmark,type BenchmarkRow} from "../src/utils/discoveryBenchmark.ts";
import {fingerprint} from "./researchIntegrity.ts";
import {readFileSync} from "node:fs";

function material(r:BenchmarkRow){
  const {id,event,text,query,source,split}=r;
  return {id,event,text,query,source,split};
}
function labels(r:BenchmarkRow){
  return {language:r.language,relevant:r.relevant,paths:[...r.paths].sort()};
}
function checked(rows:BenchmarkRow[]){
  evaluateBenchmark(rows,rows?.[0]?.split);
  return new Map(rows.map(r=>[r.id,r]));
}
export function blind(rows:BenchmarkRow[]){
  if(!Array.isArray(rows)||!rows.length)throw Error("Missing benchmark rows");
  return rows.map(r=>({...material(r),language:null,relevant:null,paths:null}));
}
export function adjudicate(final:BenchmarkRow[],a:BenchmarkRow[],b:BenchmarkRow[]){
  const sets=[checked(a),checked(b)];
  checked(final);
  if(sets.some(set=>set.size!==final.length))throw Error("Incomplete reviews");
  return final.map(r=>{
    const reviews=sets.map(set=>{
      const v=set.get(r.id);
      if(!v||fingerprint(material(r))!==fingerprint(material(v)))throw Error("Changed review material "+r.id);
      const reviewer=(v as BenchmarkRow & {reviewer?:string}).reviewer?.trim();
      if(!reviewer)throw Error("Missing reviewer ID");
      return {reviewer,...labels(v)};
    });
    if(reviews[0].reviewer.toLowerCase()===reviews[1].reviewer.toLowerCase())throw Error("Distinct reviewers required");
    const disputed=[a,b].some((_,i)=>fingerprint(labels(r))!==fingerprint(labels(sets[i].get(r.id)!)));
    const note=(r as BenchmarkRow & {adjudication?:string}).adjudication?.trim();
    if(disputed&&!note)throw Error("Adjudication required for "+r.id);
    return {...material(r),...labels(r),reviews,adjudication:note??""};
  });
}
export function publication(rows:BenchmarkRow[],split:"development"|"heldout"){
  if(!["development","heldout"].includes(split))throw Error("Unknown split");
  const {retrieval_errors,...scores}=evaluateBenchmark(rows,split);
  const body={
    schema_version:"oasios-benchmark-release-v1",
    engine_version:JSON.parse(readFileSync(new URL("../package.json",import.meta.url),"utf8")).version,
    evaluator_sha256:fingerprint(["discovery","regional","discoveryBenchmark"].map(n=>readFileSync(new URL("../src/utils/"+n+".ts",import.meta.url),"utf8"))),
    dataset_sha256:fingerprint(rows),
    review_status:"Provided labels only. Reviewer independence is unverified.",
    error_count:retrieval_errors.length,...scores,
  };
  return {...body,report_sha256:fingerprint(body)};
}
