import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import { buildAnalysisSuite } from "../analysisEngine.ts";
import { enforceAllowedHost } from "../../server.ts";
import { selectEvidenceSignals } from "../parameterEngine.ts";
import { processRawSignal } from "../signalEngine.ts";
import { OasiosStore } from "../store.ts";
import {
  getEffectiveObservationOrigin,
  normalizeDataOrigin,
} from "../timeSeriesEngine.ts";

test("missing or unknown data_origin always normalizes to illustrative_seed", () => {
  assert.equal(normalizeDataOrigin(undefined), "illustrative_seed");
  assert.equal(normalizeDataOrigin(null), "illustrative_seed");
  assert.equal(normalizeDataOrigin(""), "illustrative_seed");
  assert.equal(normalizeDataOrigin("unknown"), "illustrative_seed");
  assert.equal(normalizeDataOrigin("illustrative_seed"), "illustrative_seed");
  assert.equal(normalizeDataOrigin("verified_external"), "verified_external");

  assert.equal(getEffectiveObservationOrigin({}), "illustrative_seed");
  assert.equal(
    getEffectiveObservationOrigin({ data_origin: "verified_external" }),
    "verified_external"
  );

  const suite = buildAnalysisSuite({
    experiments: [],
    scenarios: [],
    signals: [],
    parameterSetSignals: [],
    scenarioSignals: [],
    validationResults: [],
    calibrationReports: [],
    quantitativeObservations: [
      {
        id: "obs-no-origin",
        indicator_id: "ind_compute_elasticity",
        observed_date: "2026-01-01",
        value: 17.5,
        unit: "log10 FLOP",
        source_name: "Legacy Unverified Row",
        source_url: "https://example.org/legacy",
        note: null,
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    foresightScorecards: [],
  });
  assert.equal(suite.empirical_layer.verified_observations_count, 0);
  assert.equal(suite.empirical_layer.summary_status, "insufficient_data");
});

test("store loadFromDisk migrates shipped seed data to 0 verified observations and tags 14 hardcoded signals illustrative_seed", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-migrate-"));
  try {
    const seedPath = path.resolve(process.cwd(), "data/seed/oasios_store.json");
    const copyPath = path.join(dir, "oasios_store.json");
    fs.copyFileSync(seedPath, copyPath);

    const store = new OasiosStore(copyPath);
    const loaded = store.loadFromDisk();
    assert.equal(loaded, true);

    const verifiedObs = store.quantitativeObservations.filter(
      (o) => o.data_origin === "verified_external"
    );
    assert.equal(verifiedObs.length, 0);
    assert.ok(store.quantitativeObservations.length >= 8);
    assert.ok(
      store.quantitativeObservations.every((o) => o.data_origin === "illustrative_seed")
    );

    const illustrativeSignals = [...store.signals.values()].filter(
      (s) => s.data_origin === "illustrative_seed"
    );
    assert.equal(illustrativeSignals.length, 14);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("selectEvidenceSignals excludes the 14 hardcoded illustrative seed signals by default", () => {
  const illustrative = processRawSignal({
    title: "Alignment Forum Constitutional Oversight Post",
    content: "Oversight mechanisms for recursive AI capability evaluation and safety gates.",
    source_name: "alignment_forum",
    source_url: "https://www.alignmentforum.org/posts/constitutional-oversight-recursive-ai",
    signal_type: "article",
    publication_date: "2026-11-20",
  });
  assert.equal(illustrative.direction_status, "auto_unverified");

  const realSignal = processRawSignal({
    title: "Independent AI Safety Benchmark Report Released",
    content: "New empirical evaluation scores show measurable gains in interpretability tooling.",
    source_name: "openai_news",
    source_url: "https://example.org/verified-independent-report-2026",
    signal_type: "article",
    publication_date: "2026-11-21",
  });
  assert.equal(realSignal.direction_status, "auto_unverified");

  const selectedDefault = selectEvidenceSignals([illustrative, realSignal], { max_signals: 5 });
  assert.deepEqual(
    selectedDefault.map((s) => s.id),
    [realSignal.id]
  );

  const selectedOptIn = selectEvidenceSignals([illustrative, realSignal], {
    max_signals: 5,
    include_illustrative_signals: true,
  });
  assert.equal(selectedOptIn.length, 2);
});

test("getCalibrationReports loads only validation_calibration_*.json files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-cal-"));
  const store = new OasiosStore(path.join(dir, "oasios_store.json"));
  try {
    const reports = store.getCalibrationReports();
    assert.ok(reports.length > 0);
    for (const r of reports) {
      assert.match(r.filename, /^validation_calibration_.*\.json$/i);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("enforceAllowedHost allows loopback and configured hosts and rejects untrusted hosts on GET /api/*", async () => {
  const prevAllowed = process.env.OASIOS_ALLOWED_HOSTS;
  process.env.OASIOS_ALLOWED_HOSTS = "oasios.example.org";
  const app = express();
  app.use("/api", enforceAllowedHost);
  app.get("/api/ping", (_req, res) => res.json({ ok: true }));

  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");

    const okLocal = await fetch(`http://127.0.0.1:${addr.port}/api/ping`);
    assert.equal(okLocal.status, 200);

    const requestWithHost = async (host: string, origin?: string) => {
      const http = await import("node:http");
      return await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            hostname: "127.0.0.1",
            port: addr.port,
            path: "/api/ping",
            method: "GET",
            headers: origin ? { Host: host, Origin: origin } : { Host: host },
          },
          (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode ?? 0));
          }
        );
        req.on("error", reject);
        req.end();
      });
    };

    assert.equal(await requestWithHost("localhost:3000"), 200);
    assert.equal(await requestWithHost("127.0.0.1:3000"), 200);
    assert.equal(await requestWithHost("[::1]:3000"), 200);
    assert.equal(await requestWithHost("oasios.example.org"), 200);
    assert.equal(await requestWithHost("evil.attacker.invalid"), 403);
  } finally {
    if (prevAllowed === undefined) delete process.env.OASIOS_ALLOWED_HOSTS;
    else process.env.OASIOS_ALLOWED_HOSTS = prevAllowed;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
