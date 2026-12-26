import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import { buildAnalysisSuite } from "../analysisEngine.ts";
import { registerSignalsAndAnalysisRoutes } from "../routes/signalsAndAnalysisRoutes.ts";
import { OasiosStore } from "../store.ts";

function createTempStore(): { store: OasiosStore; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-emp-"));
  const storePath = path.join(dir, "oasios_store.json");
  const instance = new OasiosStore(storePath);
  instance.ensureSeeded();
  return { store: instance, dir };
}

test("seeded observations are tagged illustrative_seed and do not inflate adequacy", () => {
  const { store, dir } = createTempStore();
  try {
    assert.ok(store.quantitativeObservations.length >= 8);
    assert.ok(
      store.quantitativeObservations.every((o) => o.data_origin === "illustrative_seed")
    );

    const suite = buildAnalysisSuite({
      experiments: [...store.experiments.values()],
      scenarios: [...store.scenarios.values()],
      signals: [...store.signals.values()],
      parameterSetSignals: store.parameterSetSignals,
      scenarioSignals: store.scenarioSignals,
      validationResults: store.validationResults,
      calibrationReports: store.getCalibrationReports(),
      quantitativeObservations: [...store.quantitativeObservations],
      foresightScorecards: [...store.foresightScorecards.values()],
    });

    assert.equal(suite.empirical_layer.verified_observations_count, 0);
    assert.equal(
      suite.empirical_layer.illustrative_seed_count,
      store.quantitativeObservations.length
    );
    assert.equal(suite.empirical_layer.summary_status, "insufficient_data");
    for (const ind of suite.empirical_layer.indicators) {
      assert.equal(ind.adequacy, "insufficient_data");
      assert.equal(ind.observation_count, 0);
      assert.ok((ind.seed_observation_count ?? 0) >= 2);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("verified_external observations advance adequacy from insufficient_data to partial to adequate", () => {
  const { store, dir } = createTempStore();
  try {
    const addObs = (date: string, value: number) =>
      store.addQuantitativeObservation({
        indicator_id: "ind_compute_elasticity",
        observed_date: date,
        value,
        unit: "log10 FLOP / USD-yr",
        source_name: "External Test Registry",
        source_url: "https://example.org/compute",
        data_origin: "verified_external",
      });

    addObs("2026-01-01", 17.1);
    addObs("2026-02-01", 17.2);
    addObs("2026-03-01", 17.3);

    const partialSuite = buildAnalysisSuite({
      experiments: [...store.experiments.values()],
      scenarios: [...store.scenarios.values()],
      signals: [...store.signals.values()],
      parameterSetSignals: store.parameterSetSignals,
      scenarioSignals: store.scenarioSignals,
      validationResults: store.validationResults,
      calibrationReports: store.getCalibrationReports(),
      quantitativeObservations: [...store.quantitativeObservations],
      foresightScorecards: [...store.foresightScorecards.values()],
    });
    const indPartial = partialSuite.empirical_layer.indicators.find(
      (i) => i.id === "ind_compute_elasticity"
    );
    assert.equal(indPartial?.adequacy, "partial");
    assert.equal(indPartial?.observation_count, 3);
    assert.equal(partialSuite.empirical_layer.verified_observations_count, 3);

    addObs("2026-04-01", 17.4);
    addObs("2026-05-01", 17.5);
    addObs("2026-06-01", 17.6);

    const adequateSuite = buildAnalysisSuite({
      experiments: [...store.experiments.values()],
      scenarios: [...store.scenarios.values()],
      signals: [...store.signals.values()],
      parameterSetSignals: store.parameterSetSignals,
      scenarioSignals: store.scenarioSignals,
      validationResults: store.validationResults,
      calibrationReports: store.getCalibrationReports(),
      quantitativeObservations: [...store.quantitativeObservations],
      foresightScorecards: [...store.foresightScorecards.values()],
    });
    const indAdequate = adequateSuite.empirical_layer.indicators.find(
      (i) => i.id === "ind_compute_elasticity"
    );
    assert.equal(indAdequate?.adequacy, "adequate");
    assert.equal(indAdequate?.observation_count, 6);
    assert.equal(adequateSuite.empirical_layer.verified_observations_count, 6);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bulkAddQuantitativeObservations deduplicates matching observations case-insensitively", () => {
  const { store, dir } = createTempStore();
  try {
    const first = store.bulkAddQuantitativeObservations([
      {
        indicator_id: "ind_alignment_eval_pass",
        observed_date: "2026-05-10",
        value: 0.72344,
        unit: "pass rate (0-1)",
        source_name: "METR Audit",
        data_origin: "verified_external",
      },
      {
        indicator_id: "ind_alignment_eval_pass",
        observed_date: "2026-05-10",
        value: 0.72341,
        unit: "pass rate (0-1)",
        source_name: "metr audit",
        data_origin: "verified_external",
      },
    ]);
    assert.equal(first.added.length, 1);
    assert.equal(first.duplicates, 1);
    assert.equal(first.added[0].data_origin, "verified_external");

    const second = store.bulkAddQuantitativeObservations([
      {
        indicator_id: "ind_alignment_eval_pass",
        observed_date: "2026-05-10",
        value: 0.7234,
        unit: "pass rate (0-1)",
        source_name: "METR Audit",
      },
    ]);
    assert.equal(second.added.length, 0);
    assert.equal(second.duplicates, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("scorecards distinguish pre-registered vs backfill, lock after resolution, and compute BSS + calibration bins", () => {
  const { store, dir } = createTempStore();
  try {
    const seededSuite = buildAnalysisSuite({
      experiments: [...store.experiments.values()],
      scenarios: [...store.scenarios.values()],
      signals: [...store.signals.values()],
      parameterSetSignals: store.parameterSetSignals,
      scenarioSignals: store.scenarioSignals,
      validationResults: store.validationResults,
      calibrationReports: store.getCalibrationReports(),
      quantitativeObservations: [...store.quantitativeObservations],
      foresightScorecards: [...store.foresightScorecards.values()],
    });

    // Seeded resolved scorecards are backfills, so prospective Brier must stay null
    assert.equal(seededSuite.external_validity.prospective_resolved_count, 0);
    assert.equal(seededSuite.external_validity.backfill_resolved_count, 2);
    assert.equal(seededSuite.external_validity.mean_brier_score, null);
    assert.equal(seededSuite.external_validity.brier_skill_score, null);
    assert.ok(seededSuite.external_validity.backfill_brier_score !== null);

    // Backfill detection via target_date <= issued_date
    const backfill = store.addForesightScorecard({
      question: "Retrospective question targeting the issuance date or earlier?",
      domain: "governance",
      issued_date: "2026-12-01",
      target_date: "2026-11-30",
      forecast_prob: 0.8,
      resolution_criteria: "Official registry entry.",
    });
    assert.equal(backfill.is_backfill, true);
    assert.equal(backfill.pre_registered, false);

    // Pre-registered prospective scorecards
    const p1 = store.addForesightScorecard({
      question: "Will independent audits cover >50% of frontier releases by 2027-06?",
      domain: "alignment",
      issued_date: "2026-12-01",
      target_date: "2027-06-01",
      forecast_prob: 0.9,
      resolution_criteria: "Published audit tracker >= 50%.",
    });
    const p2 = store.addForesightScorecard({
      question: "Will binding FLOP export bans halt sub-2nm AI fabs before 2027-09?",
      domain: "geopolitics",
      issued_date: "2026-12-01",
      target_date: "2027-09-01",
      forecast_prob: 0.1,
      resolution_criteria: "Verified fab moratorium announcement.",
    });
    assert.equal(p1.pre_registered, true);
    assert.equal(p1.is_backfill, false);
    assert.equal(p2.pre_registered, true);
    assert.equal(p2.is_backfill, false);

    const resolved1 = store.updateForesightScorecard(p1.id, {
      status: "resolved_yes",
      resolution_note: "Audits exceeded threshold.",
    });
    assert.equal(resolved1?.brier_score, 0.01);

    const resolved2 = store.updateForesightScorecard(p2.id, {
      status: "resolved_no",
      resolution_note: "No moratorium occurred.",
    });
    assert.equal(resolved2?.brier_score, 0.01);

    // Immutability check: resolving again or reverting must throw
    assert.throws(
      () => store.updateForesightScorecard(p1.id, { status: "open" }),
      /locked after resolution/i
    );

    const liveSuite = buildAnalysisSuite({
      experiments: [...store.experiments.values()],
      scenarios: [...store.scenarios.values()],
      signals: [...store.signals.values()],
      parameterSetSignals: store.parameterSetSignals,
      scenarioSignals: store.scenarioSignals,
      validationResults: store.validationResults,
      calibrationReports: store.getCalibrationReports(),
      quantitativeObservations: [...store.quantitativeObservations],
      foresightScorecards: [...store.foresightScorecards.values()],
    });

    assert.equal(liveSuite.external_validity.prospective_resolved_count, 2);
    assert.equal(liveSuite.external_validity.mean_brier_score, 0.01);
    // BSS = 1 - (0.01 / 0.25) = 0.96
    assert.equal(liveSuite.external_validity.brier_skill_score, 0.96);
    assert.equal(liveSuite.external_validity.calibration_bins?.length, 5);
    const lowBin = liveSuite.external_validity.calibration_bins?.find(
      (b) => b.label === "0–19%"
    );
    const highBin = liveSuite.external_validity.calibration_bins?.find(
      (b) => b.label === "80–100%"
    );
    assert.equal(lowBin?.count, 1);
    assert.equal(lowBin?.empirical_yes_rate, 0);
    assert.equal(highBin?.count, 1);
    assert.equal(highBin?.empirical_yes_rate, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("POST /api/empirical/observations/import validates CSV and JSON payloads cleanly", async () => {
  const app = express();
  app.use(express.json());
  const router = express.Router();
  registerSignalsAndAnalysisRoutes(router);
  app.use("/api", router);

  const server = app.listen(0);
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}/api`;

    const badPayload = await fetch(`${baseUrl}/empirical/observations/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(badPayload.status, 400);

    const headerOnly = await fetch(`${baseUrl}/empirical/observations/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv: "indicator_id,observed_date,value,source_name" }),
    });
    assert.equal(headerOnly.status, 400);

    const allRejectedCsv = await fetch(`${baseUrl}/empirical/observations/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        csv: [
          "indicator_id,observed_date,value,source_name,source_url,note",
          'unknown_ind,2026-01-01,1.2,"Test, Source",https://example.org,"quoted note"',
          "ind_compute_elasticity,not-a-date,17.2,Source,https://example.org,bad date",
          "ind_compute_elasticity,2026-01-01,NaN,Source,https://example.org,bad value",
          "ind_compute_elasticity,2026-01-01,17.2,,https://example.org,missing source",
          "ind_compute_elasticity,2026-01-01,17.2,Source,ftp://example.org,bad url",
        ].join("\n"),
      }),
    });
    assert.equal(allRejectedCsv.status, 201);
    const csvBody = (await allRejectedCsv.json()) as {
      imported_count: number;
      duplicate_count: number;
      rejected_count: number;
      rejected: Array<{ row: number; reason: string }>;
    };
    assert.equal(csvBody.imported_count, 0);
    assert.equal(csvBody.duplicate_count, 0);
    assert.equal(csvBody.rejected_count, 5);
    assert.match(csvBody.rejected[0].reason, /Unknown indicator_id/);
    assert.match(csvBody.rejected[1].reason, /Invalid observed_date/);
    assert.match(csvBody.rejected[2].reason, /Non-numeric value/);
    assert.match(csvBody.rejected[3].reason, /Missing source_name/);
    assert.match(csvBody.rejected[4].reason, /http:\/\//);

    const sourceUrlPolicyCsv = await fetch(
      `${baseUrl}/empirical/observations/import`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          csv: [
            "indicator_id,observed_date,value,source_name,source_url,data_origin",
            "ind_compute_elasticity,2026-02-01,18.5,Source Without URL,,verified_external",
            "ind_compute_elasticity,2026-02-02,19.0,Seed Without URL,,illustrative_seed",
          ].join("\n"),
        }),
      }
    );
    assert.equal(sourceUrlPolicyCsv.status, 201);
    const policyBody = (await sourceUrlPolicyCsv.json()) as {
      imported_count: number;
      rejected_count: number;
      rejected: Array<{ row: number; reason: string }>;
    };
    assert.equal(policyBody.rejected_count, 1);
    assert.equal(policyBody.imported_count, 1);
    assert.match(policyBody.rejected[0].reason, /source_url/i);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("POST /api/empirical/observations enforces http/https source_url for verified_external", async () => {
  const app = express();
  app.use(express.json());
  const router = express.Router();
  registerSignalsAndAnalysisRoutes(router);
  app.use("/api", router);

  const server = app.listen(0);
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}/api`;

    const missingDefault = await fetch(`${baseUrl}/empirical/observations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        indicator_id: "ind_compute_elasticity",
        observed_date: "2026-04-01",
        value: 18.1,
        source_name: "Unverified Lab Entry",
      }),
    });
    assert.equal(missingDefault.status, 201);
    const missingDefaultJson = (await missingDefault.json()) as {
      observation: { data_origin: string };
    };
    assert.equal(missingDefaultJson.observation.data_origin, "illustrative_seed");

    const emptyVerified = await fetch(`${baseUrl}/empirical/observations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        indicator_id: "ind_compute_elasticity",
        observed_date: "2026-04-01",
        value: 18.1,
        source_name: "External Lab",
        source_url: "   ",
        data_origin: "verified_external",
      }),
    });
    assert.equal(emptyVerified.status, 400);
    assert.match(((await emptyVerified.json()) as { error: string }).error, /source_url/i);

    const badScheme = await fetch(`${baseUrl}/empirical/observations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        indicator_id: "ind_compute_elasticity",
        observed_date: "2026-04-01",
        value: 18.1,
        source_name: "External Lab",
        source_url: "ftp://example.org/file",
        data_origin: "verified_external",
      }),
    });
    assert.equal(badScheme.status, 400);
    assert.match(((await badScheme.json()) as { error: string }).error, /http:\/\//i);

    const validVerified = await fetch(`${baseUrl}/empirical/observations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        indicator_id: "ind_compute_elasticity",
        observed_date: "2026-04-01",
        value: 18.1,
        source_name: "External Lab",
        source_url: "https://example.org/compute-report",
        data_origin: "verified_external",
      }),
    });
    assert.equal(validVerified.status, 201);
    const verifiedJson = (await validVerified.json()) as {
      observation: { data_origin: string; source_url: string };
    };
    assert.equal(verifiedJson.observation.data_origin, "verified_external");
    assert.equal(
      verifiedJson.observation.source_url,
      "https://example.org/compute-report"
    );

    const seedNoUrl = await fetch(`${baseUrl}/empirical/observations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        indicator_id: "ind_compute_elasticity",
        observed_date: "2026-04-02",
        value: 18.2,
        source_name: "Illustrative Seed",
        data_origin: "illustrative_seed",
      }),
    });
    assert.equal(seedNoUrl.status, 201);
    const seedJson = (await seedNoUrl.json()) as {
      observation: { data_origin: string; source_url: string | null };
    };
    assert.equal(seedJson.observation.data_origin, "illustrative_seed");
    assert.equal(seedJson.observation.source_url, null);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("empirical_layer indicators report date_range and exact gap to partial/adequate thresholds", () => {
  const mkObs = (id: string, date: string, value: number) => ({
    id,
    indicator_id: "ind_compute_elasticity",
    observed_date: date,
    value,
    unit: "MW",
    source_name: "Test Source",
    source_url: "https://example.org/data",
    note: null,
    data_origin: "verified_external" as const,
    created_at: `${date}T00:00:00.000Z`,
  });

  const baseInput = {
    experiments: [],
    scenarios: [],
    signals: [],
    parameterSetSignals: [],
    scenarioSignals: [],
    validationResults: [],
    calibrationReports: [],
    foresightScorecards: [],
  };

  const twoObsSuite = buildAnalysisSuite({
    ...baseInput,
    quantitativeObservations: [
      mkObs("o1", "2026-01-10", 10),
      mkObs("o2", "2026-02-20", 12),
    ],
  });
  const twoInd = twoObsSuite.empirical_layer.indicators.find(
    (i) => i.id === "ind_compute_elasticity"
  );
  assert.ok(twoInd);
  assert.equal(twoInd.adequacy, "insufficient_data");
  assert.equal(twoInd.earliest_date, "2026-01-10");
  assert.equal(twoInd.date_range, "2026-01-10 to 2026-02-20");
  assert.equal(twoInd.missing_for_partial, 1);
  assert.equal(twoInd.missing_for_adequate_obs, 4);
  assert.equal(twoInd.missing_for_adequate_dates, 0);
  assert.match(twoInd.missing_to_adequacy ?? "", /\+4 verified obs.*adequate.*\+1 obs for partial/);

  const singleDatePartialSuite = buildAnalysisSuite({
    ...baseInput,
    quantitativeObservations: [
      mkObs("o1", "2026-03-01", 10),
      mkObs("o2", "2026-03-01", 11),
      mkObs("o3", "2026-03-01", 12),
    ],
  });
  const partialInd = singleDatePartialSuite.empirical_layer.indicators.find(
    (i) => i.id === "ind_compute_elasticity"
  );
  assert.ok(partialInd);
  assert.equal(partialInd.adequacy, "partial");
  assert.equal(partialInd.date_range, "2026-03-01");
  assert.equal(partialInd.missing_for_partial, 0);
  assert.equal(partialInd.missing_for_adequate_obs, 3);
  assert.equal(partialInd.missing_for_adequate_dates, 1);
  assert.match(partialInd.missing_to_adequacy ?? "", /\+3 verified obs, \+1 distinct date/);

  const adequateSuite = buildAnalysisSuite({
    ...baseInput,
    quantitativeObservations: [
      mkObs("o1", "2026-01-01", 10),
      mkObs("o2", "2026-01-02", 11),
      mkObs("o3", "2026-01-03", 12),
      mkObs("o4", "2026-02-01", 13),
      mkObs("o5", "2026-02-02", 14),
      mkObs("o6", "2026-02-03", 15),
    ],
  });
  const adequateInd = adequateSuite.empirical_layer.indicators.find(
    (i) => i.id === "ind_compute_elasticity"
  );
  assert.ok(adequateInd);
  assert.equal(adequateInd.adequacy, "adequate");
  assert.equal(adequateInd.date_range, "2026-01-01 to 2026-02-03");
  assert.equal(adequateInd.missing_for_partial, 0);
  assert.equal(adequateInd.missing_for_adequate_obs, 0);
  assert.equal(adequateInd.missing_for_adequate_dates, 0);
  assert.equal(adequateInd.missing_to_adequacy, "Meets adequate threshold");
});

