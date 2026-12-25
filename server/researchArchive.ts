import {DatabaseSync} from "node:sqlite";
import {verify,type ResearchPackage} from "./researchPackage.ts";

export function archive(file:string,p:ResearchPackage){
  const m=verify(p);
  const db=new DatabaseSync(file);
  try {
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS oasios_packages_v1 (
        digest TEXT PRIMARY KEY, experiment TEXT NOT NULL, archived TEXT DEFAULT CURRENT_TIMESTAMP,
        scenarios INTEGER NOT NULL, payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS oasios_by_experiment ON oasios_packages_v1(experiment,archived);
      CREATE TABLE IF NOT EXISTS oasios_scenarios_v1 (
        digest TEXT REFERENCES oasios_packages_v1(digest), scenario TEXT, method TEXT, status TEXT,
        PRIMARY KEY(digest,scenario));
      CREATE INDEX IF NOT EXISTS oasios_by_scenario ON oasios_scenarios_v1(scenario);`);
    const inserted=db.prepare("INSERT INTO oasios_packages_v1(digest,experiment,scenarios,payload) VALUES(?,?,?,?) ON CONFLICT(digest) DO NOTHING")
      .run(p.sha256,m.experiment.id,m.scenarios.length,JSON.stringify(p));
    if(inserted.changes){
      const add=db.prepare("INSERT INTO oasios_scenarios_v1 VALUES(?,?,?,?)");
      for(const s of m.scenarios)add.run(p.sha256,s.id,s.generation_method,s.status);
    }
    read(db,p.sha256);
    db.exec("COMMIT");
    return inserted.changes;
  }finally{db.close();}
}
function read(db:DatabaseSync,digest:string){
  const row=db.prepare("SELECT payload FROM oasios_packages_v1 WHERE digest=?").get(digest);
  if(!row)throw Error("Unknown archive digest");
  const p=JSON.parse(String(row.payload));
  verify(p);
  if(p.sha256!==digest)throw Error("Archive key mismatch");
  return p as ResearchPackage;
}
export function browse(file:string,digest?:string){
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    return digest?read(db,digest):db.prepare("SELECT digest,experiment,archived,scenarios FROM oasios_packages_v1 ORDER BY archived DESC,digest").all();
  }finally{db.close();}
}
