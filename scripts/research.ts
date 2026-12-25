import {readFileSync,writeFileSync} from "node:fs";
import {pack,replay,summarizeReplay,verifyWithMetadata} from "../server/researchPackage.ts";
const [action,input,arg,out,...extra]=process.argv.slice(2);
const load=()=>JSON.parse(readFileSync(input,"utf8"));
function save(path:string,value:unknown){
  writeFileSync(path,JSON.stringify(value,null,2)+"\n",{flag:"wx",mode:0o600});
}
try{
  if(!input||extra.length)throw Error("Expected a command and input file");
  if(action==="pack"&&arg&&!out){
    const p=pack(load());save(arg,p);console.log(p.sha256);
  }else if(action==="replay"&&(!arg||arg==="--summary")&&!out){
    const rows=replay(load());
    if(arg==="--summary"){
      console.log(JSON.stringify({summary:summarizeReplay(rows),scenarios:rows},null,2));
    }else{
      console.log(JSON.stringify(rows,null,2));
    }
    if(rows.some(r=>r.issues.length))process.exitCode=1;
  }else if(action==="verify"&&!arg){
    const {manifest,metadata}=verifyWithMetadata(load());
    const metaSuffix=metadata
      ? ` (rev ${metadata.app_revision}, engine ${metadata.engine_version})`
      : " (legacy package without metadata)";
    console.log("Package intact",manifest.experiment.id+metaSuffix);
  }else{
    const {archive,browse}=await import("../server/researchArchive.ts");
    if(action==="archive"&&arg&&!out) console.log(archive(arg,load())?"Archived":"Already archived");
    else if(action==="list"&&!arg)console.log(JSON.stringify(browse(input),null,2));
    else if(action==="restore"&&arg&&out)save(out,browse(input,arg));
    else throw Error("See docs/research-packages.md for command arguments");
  }
}catch(e){console.error((e as Error).message);process.exitCode=1;}
