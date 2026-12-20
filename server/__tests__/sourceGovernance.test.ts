import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import { evaluateDiagnosticGate } from "../diagnosticGate.ts";
import {
  getSourceGovernance,
  getSourceGovernanceOverrides,
  setSourceGovernanceOverrides,
  withSourceGovernanceOverrides,
} from "../feedConnectors.ts";
import { registerSignalsAndAnalysisRoutes } from "../routes/signalsAndAnalysisRoutes.ts";
import { OasiosStore, store } from "../store.ts";
import type { SignalRecord } from "../types.ts";

function makeMinimalSignal(id: string, source_name: string): SignalRecord {
  return {
    id,
    source_name,
    source_url: `https://example.org/${id}`,
    title: `Signal ${id}`,
    description: `Description for ${id}`,
    content: `Observed AI capability and governance signal from ${source_name}.`,
    content_hash: `hash_${id}`,
    signal_type: "research",
    classification: "ai_capability",
    relevance_score: 0.8,
    confidence_score: 0.8,
    publication_date: "2026-01-15",
    collection_date: "2026-01-16",
    created_at: "2026-01-16T00:00:00.000Z",
    metadata: {},
  };
}

test("source governance overrides update getSourceGovernance and isolate via AsyncLocalStorage", () => {
  const prev = getSourceGovernanceOverrides();
  try {
    setSourceGovernanceOverrides([]);
    assert.equal(getSourceGovernance("github").review_status, "unreviewed_code_artifact");
    assert.equal(getSourceGovernance("github").is_override, undefined);

    // Request-scoped override must NOT leak to global state
    const scopedResult = withSourceGovernanceOverrides(
      [
        {
          slug: "github",
          review_status: "community_curated",
          license_terms: "Apache-2.0 Verified",
          editorial_note: "Reviewed org repositories only.",
        },
      ],
      () => getSourceGovernance("github")
    );
    assert.equal(scopedResult.review_status, "community_curated");
    assert.equal(scopedResult.license_terms, "Apache-2.0 Verified");
    assert.equal(scopedResult.editorial_note, "Reviewed org repositories only.");
    assert.equal(scopedResult.is_override, true);

    // Global state remains untouched
    assert.equal(getSourceGovernance("github").review_status, "unreviewed_code_artifact");
    assert.equal(getSourceGovernance("github").is_override, undefined);

    // Explicit empty override list shadows global overrides for stateless users
    setSourceGovernanceOverrides([
      { slug: "hackernews", review_status: "editorial_journalism" },
    ]);
    assert.equal(getSourceGovernance("hackernews").review_status, "editorial_journalism");
    const shadowed = withSourceGovernanceOverrides([], () =>
      getSourceGovernance("hackernews")
    );
    assert.equal(shadowed.review_status, "crowd_submitted_unverified");
  } finally {
    setSourceGovernanceOverrides(prev);
  }
});

test("verifying unverified sources clears UNVERIFIED_SOURCE_SHARE_EXCEEDED in diagnosticGate", () => {
  const prev = getSourceGovernanceOverrides();
  try {
    setSourceGovernanceOverrides([]);
    const signals: SignalRecord[] = [
      makeMinimalSignal("s1", "github"),
      makeMinimalSignal("s2", "github"),
      makeMinimalSignal("s3", "github"),
      makeMinimalSignal("s4", "hackernews"),
      makeMinimalSignal("s5", "hackernews"),
      makeMinimalSignal("s6", "arxiv"),
      makeMinimalSignal("s7", "arxiv"),
      makeMinimalSignal("s8", "openai"),
      makeMinimalSignal("s9", "deepmind"),
      makeMinimalSignal("s10", "bair"),
    ];

    const gateBefore = evaluateDiagnosticGate({
      scope: "report",
      scenarios: [],
      signals,
    });
    assert.ok(
      gateBefore.flag_reasons.some((w) => w.code === "UNVERIFIED_SOURCE_SHARE_EXCEEDED"),
      "Expected UNVERIFIED_SOURCE_SHARE_EXCEEDED when 50% of corpus is github + hackernews"
    );

    const gateAfter = withSourceGovernanceOverrides(
      [
        { slug: "github", review_status: "community_curated" },
        { slug: "hackernews", review_status: "expert_moderated_forum" },
      ],
      () =>
        evaluateDiagnosticGate({
          scope: "report",
          scenarios: [],
          signals,
        })
    );
    assert.equal(
      gateAfter.flag_reasons.some((w) => w.code === "UNVERIFIED_SOURCE_SHARE_EXCEEDED"),
      false,
      "Expected warning to clear once sources are verified"
    );
  } finally {
    setSourceGovernanceOverrides(prev);
  }
});

test("OasiosStore persists and resets source governance overrides across disk reload", () => {
  const prev = getSourceGovernanceOverrides();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-gov-"));
  const storePath = path.join(dir, "oasios_store.json");
  try {
    setSourceGovernanceOverrides([]);
    const first = new OasiosStore(storePath, null);
    first.ensureSeeded();
    const saved = first.upsertSourceGovernanceOverride({
      slug: "custom_newsletter",
      review_status: "analyst_curated_newsletter",
      license_terms: "CC BY 4.0",
      editorial_note: "Verified by research lead.",
    });
    assert.ok(saved);
    assert.equal(saved.slug, "custom_newsletter");
    assert.equal(getSourceGovernance("custom_newsletter").review_status, "analyst_curated_newsletter");

    // Clear global overrides and reload from disk to prove persistence
    setSourceGovernanceOverrides([]);
    assert.equal(getSourceGovernance("custom_newsletter").review_status, "unverified_external");

    const reloaded = new OasiosStore(storePath, null);
    reloaded.ensureSeeded();
    assert.equal(getSourceGovernance("custom_newsletter").review_status, "analyst_curated_newsletter");
    assert.equal(getSourceGovernance("custom_newsletter").license_terms, "CC BY 4.0");
    assert.equal(getSourceGovernance("custom_newsletter").is_override, true);

    assert.equal(reloaded.deleteSourceGovernanceOverride("custom_newsletter"), true);
    assert.equal(getSourceGovernance("custom_newsletter").review_status, "unverified_external");
  } finally {
    setSourceGovernanceOverrides(prev);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("governance REST routes validate review_status and support GET/PUT/DELETE", async () => {
  const prevGlobal = getSourceGovernanceOverrides();
  const prevStore = new Map(store.sourceGovernanceOverrides);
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

    const badPut = await fetch(`${baseUrl}/signals/governance/github`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ review_status: "totally_made_up_tier" }),
    });
    assert.equal(badPut.status, 400);

    const goodPut = await fetch(`${baseUrl}/signals/governance/github`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        review_status: "community_curated",
        license_terms: "MIT/Apache Repo Metadata",
        editorial_note: "Verified curated AI repos.",
      }),
    });
    assert.equal(goodPut.status, 200);
    const putJson = (await goodPut.json()) as {
      override: { slug: string; review_status: string };
    };
    assert.equal(putJson.override.slug, "github");
    assert.equal(putJson.override.review_status, "community_curated");

    const getRes = await fetch(`${baseUrl}/signals/governance`);
    assert.equal(getRes.status, 200);
    const getJson = (await getRes.json()) as {
      entries: Array<{ slug: string; review_status: string; is_override?: boolean }>;
      builtin_entries: Array<{ source_name: string; review_status: string }>;
    };
    const ghRow = getJson.entries.find((e) => e.slug === "github");
    assert.equal(ghRow?.review_status, "community_curated");
    assert.equal(ghRow?.is_override, true);
    const ghBuiltin = getJson.builtin_entries.find((e) => e.source_name === "github");
    assert.equal(ghBuiltin?.review_status, "unreviewed_code_artifact");

    const delRes = await fetch(`${baseUrl}/signals/governance/github`, {
      method: "DELETE",
    });
    assert.equal(delRes.status, 200);
    assert.equal(getSourceGovernance("github").review_status, "unreviewed_code_artifact");
  } finally {
    server.close();
    store.sourceGovernanceOverrides.clear();
    for (const [k, v] of prevStore.entries()) {
      store.sourceGovernanceOverrides.set(k, v);
    }
    setSourceGovernanceOverrides(prevGlobal);
  }
});

test("expanded source review statuses keep backend/frontend catalog parity, weights, and cap classification", async () => {
  const {
    ALL_SOURCE_REVIEW_STATUSES,
    getSourceReviewWeightMultiplier,
    UNVERIFIED_SOURCE_REVIEW_STATUSES,
  } = await import("../feedConnectors.ts");
  const { SOURCE_REVIEW_STATUS_CATALOG, UNVERIFIED_STATUS_SET } = await import(
    "../../src/constants/sourceGovernance.ts"
  );

  assert.equal(ALL_SOURCE_REVIEW_STATUSES.length, 22);
  assert.deepEqual(
    [...ALL_SOURCE_REVIEW_STATUSES].sort(),
    SOURCE_REVIEW_STATUS_CATALOG.map((s) => s.value).sort()
  );
  assert.deepEqual(
    [...UNVERIFIED_SOURCE_REVIEW_STATUSES].sort(),
    [...UNVERIFIED_STATUS_SET].sort()
  );

  // Spot-check weight multipliers for newly added types
  assert.equal(getSourceReviewWeightMultiplier("peer_reviewed_journal"), 1.05);
  assert.equal(getSourceReviewWeightMultiplier("government_regulatory_agency"), 1.05);
  assert.equal(getSourceReviewWeightMultiplier("benchmark_evaluation_org"), 1.05);
  assert.equal(getSourceReviewWeightMultiplier("regulatory_filing_or_earnings"), 1.05);
  assert.equal(getSourceReviewWeightMultiplier("prediction_market_signal"), 0.65);
  assert.equal(getSourceReviewWeightMultiplier("social_media_unverified"), 0.45);

  // Verify new unverified statuses trigger UNVERIFIED_SOURCE_SHARE_EXCEEDED (>25%)
  const signals: SignalRecord[] = [
    makeMinimalSignal("n1", "x_feed"),
    makeMinimalSignal("n2", "x_feed"),
    makeMinimalSignal("n3", "polymarket"),
    makeMinimalSignal("n4", "polymarket"),
    makeMinimalSignal("n5", "nature"),
    makeMinimalSignal("n6", "nature"),
    makeMinimalSignal("n7", "nist"),
    makeMinimalSignal("n8", "metr"),
    makeMinimalSignal("n9", "sec_edgar"),
    makeMinimalSignal("n10", "arxiv"),
  ];

  const gate = withSourceGovernanceOverrides(
    [
      { slug: "x_feed", review_status: "social_media_unverified" },
      { slug: "polymarket", review_status: "prediction_market_signal" },
      { slug: "nature", review_status: "peer_reviewed_journal" },
      { slug: "nist", review_status: "government_regulatory_agency" },
      { slug: "metr", review_status: "benchmark_evaluation_org" },
      { slug: "sec_edgar", review_status: "regulatory_filing_or_earnings" },
    ],
    () => evaluateDiagnosticGate({ scope: "report", scenarios: [], signals })
  );
  assert.ok(
    gate.flag_reasons.some((r) => r.code === "UNVERIFIED_SOURCE_SHARE_EXCEEDED"),
    "Expected social_media_unverified + prediction_market_signal (40%) to trigger the 25% cap"
  );
});

