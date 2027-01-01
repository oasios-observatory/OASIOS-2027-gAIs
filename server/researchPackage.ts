import {generateSpeculativeParameters} from "./parameterEngine.ts";
import {synthesizeScenarioPayload} from "./scenarioEngine.ts";
import {fingerprint,outputFingerprint} from "./researchIntegrity.ts";
import {applyOntologyV2NarrativeFraming} from "./emergenceOntologyV2Engine.ts";
import {buildScenarioTrajectory,buildUncertaintyQuantification} from "./trajectoryEngine.ts";
import {buildScenarioTrajectoryV2} from "./trajectoryEngineV2.ts";
import {buildStructuredWildcards} from "./wildcardShockBuilder.ts";
import {
  classifyScenarioReproduction,
  summarizeExperimentReproduction,
  type ExternalReproductionAttestation,
  type PackageMetadataV1,
} from "../src/utils/reproductionLevels.ts";
import type {ScenarioRecord,ParameterSetRecord,ExperimentRecord,ValidationRecord} from "./types.ts";

interface Manifest {
  schema_version:string;
  experiment:ExperimentRecord;
  parameter_sets:ParameterSetRecord[];
  scenarios:ScenarioRecord[];
  validation_records:ValidationRecord[];
  inventory?:{expected_scenarios?:number|null};
}
function validate(m:Manifest){
  if(m?.schema_version!=="experiment-manifest-v1" || !m.experiment?.id ||
    !Array.isArray(m.scenarios)||!m.scenarios.length||!Array.isArray(m.parameter_sets)||!Array.isArray(m.validation_records))
    throw Error("Expected a nonempty experiment manifest");
  const expected=m.inventory?.expected_scenarios;
  if(expected!=null && expected!==m.scenarios.length) throw Error("Incomplete scenario inventory");
  for(const rows of [m.parameter_sets,m.scenarios]){
    const seen=new Set<string>();
    for(const row of rows){
      if(!row.id||seen.has(row.id)||row.experiment_id!==m.experiment.id) throw Error("Invalid experiment membership");
      seen.add(row.id);
    }
  }
  const ids=new Set(m.scenarios.map(s=>s.id));
  if(m.validation_records.some(v=>!ids.has(v.scenario_id))) throw Error("Unrelated validation record");
}
export function pack(
  manifest:Manifest,
  options?:{metadata?:PackageMetadataV1},
){
  validate(manifest);
  const content:{schema_version:"oasios-package-v1";manifest:Manifest;metadata?:PackageMetadataV1}=
    options?.metadata
      ? {schema_version:"oasios-package-v1",manifest,metadata:options.metadata}
      : {schema_version:"oasios-package-v1",manifest};
  return {...content,sha256:fingerprint(content)};
}
export type ResearchPackage=ReturnType<typeof pack>;
export function verify(p:ResearchPackage){
  const {sha256,...body}=p;
  if(body.schema_version!=="oasios-package-v1"||fingerprint(body)!==sha256) throw Error("Package fingerprint mismatch");
  validate(body.manifest);
  return body.manifest;
}
export function verifyWithMetadata(p:ResearchPackage){
  const manifest=verify(p);
  return {manifest,metadata:p.metadata ?? null,sha256:p.sha256};
}
export function replay(
  p:ResearchPackage,
  options?:{externalAttestation?:ExternalReproductionAttestation | null},
){
  const m=verify(p);
  const attestation =
    options?.externalAttestation ?? p.metadata?.verification_results?.external_attestation ?? null;
  const sets=new Map(m.parameter_sets.map(ps=>[ps.id,ps]));
  return m.scenarios.map(s=>{
    const ps=sets.get(s.parameter_set_id);
    const data=s.assembled_data;
    const issues:string[]=[];
    if(!ps) {
      const classified = classifyScenarioReproduction({
        id:s.id,
        issues:["missing parameter set"],
        integrityVerified:true,
      });
      return {
        id:s.id,
        issues:["missing parameter set"],
        reproduction_level:classified.level,
        components:classified.components,
      };
    }
    let parameters=ps.parameters;
    const provenance=data.provenance??{};
    const original=provenance.generation_manifest as Record<string,unknown>|undefined;
    if(fingerprint(parameters)!==fingerprint(s.structured_data)) issues.push("parameter set mismatch");
    if(!original) issues.push("generation fingerprint unavailable");
    else {
      if(original.parameter_sha256!==fingerprint(parameters)) issues.push("parameter fingerprint mismatch");
      if(original.output_sha256!==outputFingerprint(data)) issues.push("stored output mismatch");
      if(original.evidence_trace_sha256 && (!provenance.parameter_trace || fingerprint(provenance.parameter_trace)!==original.evidence_trace_sha256)) issues.push("evidence trace mismatch");
    }
    const standard = !provenance.counterfactual_branch && Number.isInteger(s.random_seed);
    const sampled = standard && s.generation_method==="speculative";
    if(sampled){
      parameters=generateSpeculativeParameters(s.random_seed);
      if(fingerprint(parameters)!==fingerprint(ps.parameters))issues.push("seeded parameter draw differs");
    }
    const regenerate = standard && s.model_name==="oasios-deterministic-template-v2" &&
      ["speculative","evidence_based","controlled"].includes(s.generation_method) &&
      data.validation?.raw_first_pass_passed===true;
    const ontologyV2 = s.emergence_ontology_v2 ?? data.emergence_ontology_v2 ?? null;
    const rawScenario=regenerate?synthesizeScenarioPayload(parameters,s.parameter_set_id,s.generation_method,s.random_seed):data.scenario;
    const scenario=regenerate && ontologyV2
      ? applyOntologyV2NarrativeFraming(rawScenario,ontologyV2,s.generation_method)
      : rawScenario;
    if(regenerate && s.generation_method==="controlled") scenario.title=data.scenario.title;
    if(fingerprint(scenario)!==fingerprint(data.scenario))issues.push("template narrative differs");
    const uncertainty_quantification=buildUncertaintyQuantification({
      parameters,method:s.generation_method,provenance,
      evidenceSummary:ps.generation_metadata?.evidence_summary as Parameters<typeof buildUncertaintyQuantification>[0]["evidenceSummary"],
    });
    const trajectory=ontologyV2
      ? buildScenarioTrajectoryV2({parameters,ontology:ontologyV2,uncertainty:uncertainty_quantification,createdAtIso:s.created_at,provenance})
      : buildScenarioTrajectory({parameters,uncertainty:uncertainty_quantification,createdAtIso:s.created_at,provenance});
    const structured_wildcards=buildStructuredWildcards(parameters,scenario.wildcards,s.random_seed);
    const computed={trajectory,uncertainty_quantification,structured_wildcards};
    for(const key of Object.keys(computed) as (keyof typeof computed)[]){
      if(!data[key]||fingerprint(data[key])!==fingerprint(computed[key])) issues.push(key+" differs or unavailable");
    }
    const paramMode:"seeded"|"snapshot" = sampled?"seeded":"snapshot";
    const narrativeMode:"template"|"template with saved title"|"snapshot" =
      regenerate?(s.generation_method==="controlled"?"template with saved title":"template"):"snapshot";
    const classified = classifyScenarioReproduction({
      id:s.id,
      issues,
      parameters:paramMode,
      narrative:narrativeMode,
      integrityVerified:true,
      externalAttestation:attestation,
    });
    return {
      id:s.id,
      issues,
      parameters:paramMode,
      narrative:narrativeMode,
      recomputed_sha256:outputFingerprint({...data,scenario,...computed}),
      reproduction_level:classified.level,
      components:classified.components,
    };
  });
}
export function summarizeReplay(
  rows:ReturnType<typeof replay>,
){
  const classified = rows.map(r=>
    classifyScenarioReproduction({
      id:r.id,
      issues:r.issues,
      parameters:r.parameters,
      narrative:r.narrative,
      integrityVerified:true,
      externalAttestation:r.reproduction_level==="independently_reproduced"
        ? {attested_by:"external",attested_at:"recorded",digest_matched:"0".repeat(64)}
        : null,
    }),
  );
  return summarizeExperimentReproduction(classified);
}
