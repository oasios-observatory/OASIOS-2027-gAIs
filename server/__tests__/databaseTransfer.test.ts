import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createOasiosApp } from "../../server.ts";
import { OasiosStore } from "../store.ts";
import {
  buildDatabaseExportBundle,
  canonicalizeUrlForDedup,
  planAndValidateDatabaseMerge,
} from "../transferEngine.ts";

function makeTempStore(name: string): { store: OasiosStore; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `oasios-transfer-${name}-`));
  const s = new OasiosStore(path.join(dir, "store.json"));
  s.ensureSeeded();
  return {
    store: s,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test("Machine A export merges net-new scenarios & signals into Machine B and re-import is strictly idempotent", async () => {
  const machineA = makeTempStore("a");
  const machineB = makeTempStore("b");

  try {
    // Machine A ingests a new unique signal and runs a unique experiment
    const sigRes = machineA.store.ingestSignal({
      title: "Photonic Interconnect Fabric Doubles Frontier Training Cluster Bandwidth",
      content:
        "Optical wafer-scale interconnects reduce inter-node training latency across distributed compute clusters.",
      source_name: "nature_photon",
      source_url: "https://example.org/research/photonic-fabric",
      signal_type: "research_paper",
      publication_date: "2026-12-01",
    });
    assert.equal(sigRes.duplicate, false);

    const createdExp = machineA.store.createExperiment({
      name: "Machine-A Unique Speculative Run",
      description: "Cross-machine transfer test batch",
      generation_method: "speculative",
      random_seed: 9876,
    });
    const runOut = await machineA.store.runExperiment(createdExp.id, {
      count: 2,
      useOllama: false,
    });
    assert.ok(runOut);
    assert.equal(runOut.scenarios.length, 2);

    const bundle = machineA.store.exportDatabaseBundle({ scope: "all" });
    assert.equal(bundle.format, "oasios-db-bundle");
    assert.equal(bundle.counts.scenarios, machineA.store.scenarios.size);
    assert.equal(bundle.counts.signals, machineA.store.signals.size);

    const bInitialSignals = machineB.store.signals.size;
    const bInitialScenarios = machineB.store.scenarios.size;

    // 1. Dry-run preview does not mutate Machine B
    const dryPlan = machineB.store.importDatabaseBundle(bundle, { dryRun: true });
    assert.equal(dryPlan.dry_run, true);
    assert.equal(dryPlan.summary.signals.to_import, 1);
    assert.equal(dryPlan.summary.scenarios.to_import, 2);
    assert.equal(machineB.store.signals.size, bInitialSignals);
    assert.equal(machineB.store.scenarios.size, bInitialScenarios);

    // 2. Execute merge on Machine B
    const mergePlan = machineB.store.importDatabaseBundle(bundle, { dryRun: false });
    assert.equal(mergePlan.summary.signals.to_import, 1);
    assert.equal(mergePlan.summary.scenarios.to_import, 2);
    assert.equal(machineB.store.signals.size, bInitialSignals + 1);
    assert.equal(machineB.store.scenarios.size, bInitialScenarios + 2);
    assert.ok(machineB.store.signals.has(sigRes.signal.id));

    // 3. Re-importing the exact same bundle catches every record as a duplicate
    const secondPlan = machineB.store.importDatabaseBundle(bundle, { dryRun: false });
    assert.equal(secondPlan.summary.total_new_records, 0);
    assert.equal(secondPlan.summary.signals.to_import, 0);
    assert.equal(secondPlan.summary.scenarios.to_import, 0);
    assert.equal(secondPlan.summary.signals.duplicates_skipped, bundle.signals.length);
    assert.equal(secondPlan.summary.scenarios.duplicates_skipped, bundle.scenarios.length);
  } finally {
    machineA.cleanup();
    machineB.cleanup();
  }
});

test("Cross-UUID duplicate signals (matching tracking-stripped URL or title+source+date) are skipped and scenario provenance remaps to target ID", async () => {
  const machineA = makeTempStore("remap-a");
  const machineB = makeTempStore("remap-b");

  try {
    // Machine B already ingested an article cleanly
    const bSig = machineB.store.ingestSignal({
      title: "International Compute Verification Accord Signed by 18 Jurisdictions",
      content:
        "Multilateral oversight framework establishes hardware metering thresholds for frontier training.",
      source_name: "gov_digest",
      source_url: "https://accord.example.org/treaty/compute-verification/",
      signal_type: "policy_brief",
      publication_date: "2026-12-02",
    });

    // Machine A ingested the same article via tracking URL (different UUID + query string!)
    const aSig = machineA.store.ingestSignal({
      title: "International Compute Verification Accord Signed by 18 Jurisdictions",
      content:
        "Updated feed abstract: multilateral oversight framework establishes hardware metering thresholds.",
      source_name: "gov_digest",
      source_url:
        "https://accord.example.org/treaty/compute-verification?utm_source=rss&utm_medium=feed#top",
      signal_type: "policy_brief",
      publication_date: "2026-12-02",
    });
    assert.notEqual(aSig.signal.id, bSig.signal.id);
    assert.equal(
      canonicalizeUrlForDedup(aSig.signal.source_url),
      canonicalizeUrlForDedup(bSig.signal.source_url)
    );

    // Create a Machine-A scenario linked to aSig.signal.id
    const exp = machineA.store.createExperiment({
      name: "Machine-A Remap Verification Run",
      generation_method: "speculative",
      random_seed: 4242,
    });
    const runOut = await machineA.store.runExperiment(exp.id, {
      count: 1,
      useOllama: false,
    });
    assert.ok(runOut && runOut.scenarios.length === 1);
    const sc = runOut.scenarios[0];
    machineA.store.scenarioSignals.push({
      scenario_id: sc.id,
      signal_id: aSig.signal.id,
      relationship_description: "Anchored on verification accord signal.",
    });

    const bundle = machineA.store.exportDatabaseBundle({ scope: "all" });
    const mergePlan = machineB.store.importDatabaseBundle(bundle, { dryRun: false });

    assert.equal(mergePlan.summary.signals.to_import, 0);
    assert.equal(mergePlan.id_remaps.signals[aSig.signal.id], bSig.signal.id);

    const dupEntry = mergePlan.duplicates.signals.find(
      (d) => d.incoming_id === aSig.signal.id
    );
    assert.ok(dupEntry);
    assert.equal(dupEntry.matched_id, bSig.signal.id);
    assert.equal(dupEntry.reason, "matching canonical source_url");

    const importedLinks = machineB.store.scenarioSignals.filter(
      (l) => l.scenario_id === sc.id
    );
    assert.ok(importedLinks.some((l) => l.signal_id === bSig.signal.id));
    assert.ok(!importedLinks.some((l) => l.signal_id === aSig.signal.id));
  } finally {
    machineA.cleanup();
    machineB.cleanup();
  }
});

test("Export scope filtering works and malformed bundle items are rejected without poisoning valid additions", () => {
  const machineA = makeTempStore("filter-a");
  const machineB = makeTempStore("filter-b");

  try {
    const signalsOnly = machineA.store.exportDatabaseBundle({ scope: "signals" });
    assert.equal(signalsOnly.scenarios.length, 0);
    assert.ok(signalsOnly.signals.length > 0);

    const scenariosOnly = machineA.store.exportDatabaseBundle({ scope: "scenarios" });
    assert.equal(scenariosOnly.signals.length, 0);
    assert.ok(scenariosOnly.scenarios.length > 0);

    // Build a custom bundle with 1 invalid scenario + 1 invalid signal + 1 valid novel signal
    const validBundle = buildDatabaseExportBundle(
      {
        experiments: [],
        parameterSets: [],
        scenarios: [],
        validationRecords: [],
        signals: [
          {
            id: "sig_valid_new_01",
            title: "Sub-Nanosecond Wafer Routing Benchmark",
            description: "Novel hardware bottleneck report.",
            source_name: "ieee_custom",
            source_url: "https://example.org/wafer-routing-01",
            publication_date: "2026-12-03",
            collection_date: "2026-12-03T00:00:00.000Z",
            signal_type: "research_paper",
            classification: "technological_breakthrough",
            relevance_score: 0.72,
            confidence_score: 0.85,
            content:
              "Experiments show sub-nanosecond on-wafer routing lowers distributed inference synchronization overhead.",
            metadata: {},
            content_hash: "customhashwafer01",
            created_at: "2026-12-03T00:00:00.000Z",
          },
        ],
      },
      { scope: "all", sourceMode: "local" }
    );

    const poisonedBundle = {
      ...validBundle,
      signals: [
        ...validBundle.signals,
        { id: "bad_sig", title: "", content: "" }, // invalid empty signal
      ],
      scenarios: [
        {
          id: "bad_sc_1",
          title: "Corrupt Schema Scenario",
          generation_method: "speculative",
          structured_data: { bogus: true },
          assembled_data: { scenario: { title: "Corrupt" } },
        },
      ],
    };

    const plan = planAndValidateDatabaseMerge({
      existing: {
        experiments: [...machineB.store.experiments.values()],
        parameterSets: [...machineB.store.parameterSets.values()],
        scenarios: [...machineB.store.scenarios.values()],
        signals: [...machineB.store.signals.values()],
        validationRecords: [...machineB.store.validationResults],
      },
      bundle: poisonedBundle,
      dryRun: true,
    });

    assert.equal(plan.summary.signals.to_import, 1);
    assert.equal(plan.summary.signals.invalid_skipped, 1);
    assert.equal(plan.summary.scenarios.to_import, 0);
    assert.equal(plan.summary.scenarios.invalid_skipped, 1);
    assert.equal(plan.invalid.length, 2);
  } finally {
    machineA.cleanup();
    machineB.cleanup();
  }
});

test("HTTP /api/database/export, /api/database/import, and /api/pipeline/prepare-database-merge endpoints enforce dry-run and validation", async () => {
  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-http-transfer-"));
  const app = createOasiosApp({ isProd: true, distDir: tmpDist });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const base = `http://127.0.0.1:${addr.port}`;

    const exportRes = await fetch(`${base}/api/database/export?scope=all&download=1`);
    assert.equal(exportRes.status, 200);
    const disp = exportRes.headers.get("content-disposition") ?? "";
    assert.ok(disp.includes("oasios-db-all-"));
    const exportedBundle = (await exportRes.json()) as {
      format: string;
      scenarios: unknown[];
      signals: unknown[];
    };
    assert.equal(exportedBundle.format, "oasios-db-bundle");
    assert.ok(exportedBundle.scenarios.length > 0);

    // Dry-run import against self reports 0 net new records
    const dryRes = await fetch(`${base}/api/database/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bundle: exportedBundle, dry_run: true }),
    });
    assert.equal(dryRes.status, 200);
    const dryPlan = (await dryRes.json()) as {
      dry_run: boolean;
      summary: { total_new_records: number; scenarios: { duplicates_skipped: number } };
    };
    assert.equal(dryPlan.dry_run, true);
    assert.equal(dryPlan.summary.total_new_records, 0);
    assert.equal(dryPlan.summary.scenarios.duplicates_skipped, exportedBundle.scenarios.length);

    // Stateless Firestore prepare-database-merge against empty workspace proposes full import
    const prepRes = await fetch(`${base}/api/pipeline/prepare-database-merge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        existing: {
          experiments: [],
          parameterSets: [],
          scenarios: [],
          signals: [],
          validationRecords: [],
        },
        bundle: exportedBundle,
        dry_run: true,
      }),
    });
    assert.equal(prepRes.status, 200);
    const prepPlan = (await prepRes.json()) as {
      summary: { scenarios: { to_import: number }; signals: { to_import: number } };
    };
    assert.equal(prepPlan.summary.scenarios.to_import, exportedBundle.scenarios.length);
    assert.equal(prepPlan.summary.signals.to_import, exportedBundle.signals.length);

    // Reject malformed payload
    const badRes = await fetch(`${base}/api/database/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bundle: { foo: "bar" }, dry_run: true }),
    });
    assert.equal(badRes.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});
