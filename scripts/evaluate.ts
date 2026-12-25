import {readFileSync,writeFileSync} from "node:fs";
import {adjudicate,blind,publication} from "../server/independentEvaluation.ts";
import {evaluateForecasts} from "../src/utils/forecastEvaluation.ts";
import {backtest} from "../src/utils/backtest.ts";
import {fingerprint} from "../server/researchIntegrity.ts";

function read(path:string){return JSON.parse(readFileSync(path,"utf8"));}
function save(path:string,value:unknown){
  writeFileSync(path,JSON.stringify(value,null,2)+"\n",{flag:"wx",mode:0o600});
}
try{
  const [action,input,...args]=process.argv.slice(2);
  const data=read(input);
  if(action==="blind"&&args.length===1)save(args[0],blind(data));
  else if(action==="adjudicate"&&args.length===3)save(args[2],adjudicate(data,read(args[0]),read(args[1])));
  else if(action==="publish"&&args.length===2){
    const split=args[0];
    if(split!=="development"&&split!=="heldout")throw Error("Choose development or heldout");
    save(args[1],publication(data,split));
  }else if(action==="verify"&&args.length===1){
    const report=read(args[0]);
    if(fingerprint(publication(data,report.split))!==fingerprint(report))throw Error("Release differs from recomputed results");
    console.log("Verified",report.report_sha256);
  }else if(action==="forecast" && args.length===3){
    const cards=Array.isArray(data)?data:data?.foresightScorecards;
    if(!Array.isArray(cards))throw Error("Expected a scorecard array or server snapshot");
    const supplement=evaluateForecasts(cards,args[0],args[1]);
    save(args[2],{...supplement,input_sha256:fingerprint(cards)});
  }else if(action==="backtest"&&args.length===3){
    const cards=Array.isArray(data)?data:data.foresightScorecards;
    const report=backtest(cards,args[0],args[1]);
    save(args[2],{...report,input_sha256:fingerprint(cards)});
  }else throw Error("See docs/independent-evaluation.md for command arguments");
}catch(e){console.error((e as Error).message);process.exitCode=1;}
