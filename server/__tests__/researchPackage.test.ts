import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {CONTROLLED_PRESETS} from "../controlledPresets.ts";
import {generateControlledScenarioStateless} from "../controlledEngine.ts";
import {pack,replay,verify} from "../researchPackage.ts";
import {archive,browse} from "../researchArchive.ts";
import {portablePackage} from "../../src/utils/packageEncoding.ts";
import {experimentManifest} from "../../src/utils/researchIntegrity.ts";
test("portable browser package round trips through SQLite and replays offline",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"oasios08-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,"research.sqlite");
  const preset=CONTROLLED_PRESETS[0];
  const r=await generateControlledScenarioStateless({
    configuration_mode:"extreme_preset",preset_id:preset.id,parameters:preset.parameters,
    experimental_role:preset.experimental_role,parameters_locked:true,random_seed:42,
    use_ollama:false,apply_auto_repair:false,
  });
  const m=experimentManifest(r.experiment,[r.scenario],[r.parameterSet],r.validationRecords);
  const p=pack(m);
  assert.deepEqual(await portablePackage(m),p);
  assert.equal(archive(file,p),1);
  assert.equal(archive(file,p),0);
  const restored=JSON.parse(JSON.stringify(browse(file,p.sha256)));
  assert.equal(verify(restored).experiment.id,r.experiment.id);
  assert.deepEqual(replay(restored)[0].issues,[]);
  restored.manifest.scenarios[0].assembled_data.trajectory.peak_flashpoint_risk=9;
  assert.throws(()=>verify(restored));
  assert.ok(replay(pack(restored.manifest))[0].issues.length);
  assert.throws(()=>pack({...m,scenarios:[]}));
  assert.throws(()=>browse(file,"missing"));
});

test("seeded speculative experiment replays independently",async()=>{
  const {executeExperimentStateless}=await import("../pipelineStateless.ts");
  const r=await executeExperimentStateless({name:"replay",generation_method:"speculative",signals:[],random_seed:224,count:3,use_ollama:false});
  const rows=replay(pack(experimentManifest(r.experiment,r.scenarios,r.parameterSets,r.validationRecords)));
  assert.equal(rows.length,3);
  for(const row of rows){
    assert.deepEqual(row.issues,[]);
    assert.equal(row.parameters,"seeded");
  }
  assert.ok(rows.some(r=>r.narrative==="template"));
});
