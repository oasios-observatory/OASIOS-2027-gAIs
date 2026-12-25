# OASIOS 0.4 · Research integrity

## Reading a scenario

Open **Scenarios** and select a record. The integrity panel separates scenario checks, empirical coverage, uncertainty and trajectory availability. Expand **Generation manifest** to see provenance for newly generated records.

- **Checks passed** means the scenario passed the configured validation pipeline. It makes no claim about future accuracy.
- **Empirical coverage** describes the model's attribution of input dimensions. Empirical signals have weight 1 and ecosystem-derived inputs have weight 0.7. Controlled counterfactuals receive zero by design and remain excluded from pooled statistics. Unavailable coverage has no numerical value.
- **Reconstructed** identifies outputs derived from an older record when its original values were missing. Older releases may already have filled gaps without recording that distinction.
- **Flashpoint risk index** measures modelled stress. Treat 0.8 as an index value on a 0–1 scale. The model has no calibration establishing an 80% event probability.

New trajectories choose the maximum using unrounded phase values. Exact ties select the latest phase. Stored summary scores retain three decimal places. Previously saved trajectories keep their existing values.

## Auditing an experiment

In **Experiments**, choose **Download manifest**. Local workspaces can also use GET `/api/experiments/:id/manifest`. Signed-in workspaces export the loaded Firebase records in the browser. Wait for synchronization before exporting. Inspect the inventory for missing parameter sets and missing generation manifests.

The JSON includes experiment configuration, parameter sets, scenarios and validation records. It may contain private research text and evidence metadata. Review it before sharing. Keep the database backup and original evidence corpus separately. A manifest contains the available evidence links and snapshots and does not replace a database backup.

Run the following in the project directory.

```bash
npm run verify:manifest -- /path/to/manifest.json
```

Verification compares the scenario parameters to the associated parameter set and checks the recorded SHA-256 fingerprints of parameters and generated outputs. The output fingerprint covers the structured scenario, trajectory, uncertainty and structured wildcards in that order. Object keys are sorted recursively. Array order is significant. The command exits unsuccessfully for mismatches, missing fingerprints, empty exports or inconsistent counts. Missing legacy fingerprints indicate limited auditability and do not establish corruption.

The check detects differences from recorded fingerprints. It cannot authenticate authorship, verify every metadata field or guarantee replay of a stochastic model. Preserve an independently archived copy for comparison.

New records carry a generation manifest inside assembled data provenance. Git identifies the base commit when available. Packaged deployments may set OASIOS_GIT_COMMIT to a full commit ID. The source fingerprint covers selected computational modules, including uncommitted edits. Historical records retain their original provenance. No migration or regeneration is required.

## Canonical stress tests

Run `npm run run:canonical` to write a new timestamped report. Existing files remain intact. Version 0.4 preserves the meaning of `all_valid` as parameter validity. Check `all_scenarios_validated` and `outputs_complete` separately. The latter checks trajectory summary fields and phase presence, uncertainty summary availability and coverage range. The command exits unsuccessfully if any check fails.

Missing coverage, peak index and maximum alignment lag use JSON null. Older reports may contain zero placeholders. Use the engine version when comparing historical results.
