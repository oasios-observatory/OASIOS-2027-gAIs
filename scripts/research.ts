import {readFileSync,writeFileSync} from "node:fs";
import {pack,replay,verify} from "../server/researchPackage.ts";
const [action,input,arg,out,...extra]=process.argv.slice(2);
const load=()=>JSON.parse(readFileSync(input,"utf8"));
function save(path:string,value:unknown){
  writeFileSync(path,JSON.stringify(value,null,2)+"\n",{flag:"wx",mode:0o600});
}
try{
  if(!input||extra.length)throw Error("Expected a command and input file");
  if(action==="pack"&&arg&&!out){
    const p=pack(load());save(arg,p);console.log(p.sha256);
  }else if(action==="replay"&&!arg){
    const rows=replay(load());
    console.log(JSON.stringify(rows,null,2));
    if(rows.some(r=>r.issues.length))process.exitCode=1;
  }else if(action==="verify"&&!arg){
    console.log("Package intact",verify(load()).experiment.id);
  }else{
    const {archive,browse}=await import("../server/researchArchive.ts");
    if(action==="archive"&&arg&&!out) console.log(archive(arg,load())?"Archived":"Already archived");
    else if(action==="list"&&!arg)console.log(JSON.stringify(browse(input),null,2));
    else if(action==="restore"&&arg&&out)save(out,browse(input,arg));
    else throw Error("See docs/research-packages.md for command arguments");
  }
}catch(e){console.error((e as Error).message);process.exitCode=1;}
