import assert from "node:assert/strict";
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {appendForecastEvent, exportForecastScorecards, verifyForecastRegistry} from "../forecastRegistry.ts";
import {backtest} from "../../src/utils/backtest.ts";

const revision = {
  forecast_prob: 0.2,
  evidence: {
    cutoff_at: "2025-01-01T00:00:00.000Z",
    snapshot_sha256: "a".repeat(64),
    source_coverage: "Two designated public sources",
  },
  model: {
    name: "Reference model",
    version: "1",
    configuration_sha256: "b".repeat(64),
    ontology_version: "2025.1",
  },
};
const registration = {
  id: "example",
  question: "Will the agency publish the revised series?",
  domain: "statistics",
  target_date: "2025-01-10",
  resolution_criteria: "The designated agency lists the new series by the target date.",
  ...revision,
};
const resolution = {
  id: "example",
  status: "resolved_yes",
  evidence_ref: "https://example.org/series",
  resolution_note: "The reference lists the series.",
  reviewer: "reviewer-1",
};

function fixture(t: {after: (cleanup: () => void) => void}) {
  const dir = mkdtempSync(join(tmpdir(), "oasios-registry-"));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return join(dir, "forecasts.jsonl");
}

test("forecast registry exports only information available in the evaluation window", t => {
  const path = fixture(t);
  const registered = appendForecastEvent(path, "register", registration, new Date("2025-01-02"));
  appendForecastEvent(path, "amend", {id: "example", ...revision, forecast_prob: 0.7}, new Date("2025-01-06"));
  const final = appendForecastEvent(path, "resolve", resolution, new Date("2025-01-11"));
  assert.equal(registered.previous_sha256, null);
  assert.notEqual(final.previous_sha256, registered.sha256);
  assert.deepEqual(verifyForecastRegistry(path, final.sha256), {head: final.sha256, entries: 3, forecasts: 1});
  const cards = exportForecastScorecards(path, "2025-01-05", "2025-01-11");
  assert.equal(cards[0].forecast_prob, 0.2);
  assert.equal(cards[0].resolution_criteria, registration.resolution_criteria);
  assert.equal(backtest(cards, "2025-01-05", "2025-01-11").scored, 1);
  assert.equal(exportForecastScorecards(path, "2025-01-06", "2025-01-11")[0].forecast_prob, 0.7);
  assert.deepEqual(exportForecastScorecards(path, "2025-01-01", "2025-01-11"), []);
  const pending = exportForecastScorecards(path, "2025-01-05", "2025-01-10")[0];
  assert.equal(pending.status, "open");
  assert.equal(pending.resolution_note, null);
  assert.equal(pending.evidence_ref, null);
  assert.equal(pending.updated_at, registered.recorded_at);
});

test("forecast registry rejects invalid changes without mutating the ledger", t => {
  const path = fixture(t);
  const forecastAt = new Date("2025-01-02");
  assert.throws(() => appendForecastEvent(path, "register", {...registration, issued_date: "2025-01-01"}, forecastAt));
  assert.throws(() => appendForecastEvent(path, "register", registration, new Date("2024-12-31")), /Evidence cutoff/);
  appendForecastEvent(path, "register", registration, forecastAt);
  const initial = readFileSync(path, "utf8");
  assert.throws(() => appendForecastEvent(path, "register", registration, forecastAt), /already registered/);
  assert.throws(() => appendForecastEvent(path, "resolve", resolution, new Date("2025-01-09")), /UTC target date/);
  assert.throws(() => appendForecastEvent(path, "amend", {id: "example", ...revision}, new Date("2025-01-10")), /UTC target date/);
  assert.throws(() => appendForecastEvent(path, "amend", {id: "example", ...revision, target_date: "2025-02-01"}, forecastAt));
  assert.throws(() => appendForecastEvent(path, "amend", {id: "example", ...revision}, new Date("2025-01-01")), /moved backwards/);
  assert.equal(readFileSync(path, "utf8"), initial);
  appendForecastEvent(path, "resolve", {...resolution, status: "ambiguous"}, new Date("2025-01-10"));
  assert.equal(exportForecastScorecards(path, "2025-01-05", "2025-01-10")[0].status, "ambiguous");
  assert.throws(() => appendForecastEvent(path, "resolve", resolution, new Date("2025-01-11")), /finalized/);
});

test("forecast registry detects changed rows, partial writes, and rollback against a checkpoint", t => {
  const path = fixture(t);
  appendForecastEvent(path, "register", registration, new Date("2025-01-02"));
  const first = readFileSync(path, "utf8");
  const final = appendForecastEvent(path, "resolve", resolution, new Date("2025-01-10"));
  const complete = readFileSync(path, "utf8");
  writeFileSync(path, complete.replace('"forecast_prob":0.2', '"forecast_prob":0.3'));
  assert.throws(() => verifyForecastRegistry(path), /hash chain mismatch/);
  writeFileSync(path, complete.slice(0, -1));
  assert.throws(() => exportForecastScorecards(path, "2025-01-05", "2025-01-10"), /incomplete entry/);
  writeFileSync(path, first);
  assert.throws(() => verifyForecastRegistry(path, final.sha256), /expected checkpoint/);
});
