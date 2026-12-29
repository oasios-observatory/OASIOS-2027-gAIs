import assert from "node:assert/strict";
import test from "node:test";
import { buildDvlMilestoneSummaries } from "../utils/dvlStatusSummary.ts";
import type { FeedSourceItem, ForesightScorecard, ScenarioItem } from "../types.ts";

test("buildDvlMilestoneSummaries returns all 6 milestones (D0–D5) with live counts and honest gates", () => {
  const feeds = [
    { id: "openai_news", name: "OpenAI News" },
    { id: "import_ai", name: "Import AI" },
  ] as FeedSourceItem[];

  const foresightScorecards = [
    {
      id: "1f8dbf58-b98d-4285-85d4-0b92aa781759",
      verification_status: "needs_primary_source_re_adjudication",
    },
  ] as unknown as ForesightScorecard[];

  const scenarios = [
    { id: "s1", assembled_data: {} },
    { id: "s2", assembled_data: { emergence_ontology_v2: { emergence_status: "emerged" } } },
  ] as unknown as ScenarioItem[];

  const { counts, milestones } = buildDvlMilestoneSummaries({
    feeds,
    scenarios,
    foresightScorecards,
  });

  assert.equal(counts.primaryFeeds, 1);
  assert.equal(counts.digestFeeds, 1);
  assert.equal(counts.totalScorecards, 1);
  assert.equal(counts.needsReAdjudication, 1);
  assert.equal(counts.v1Scenarios, 1);
  assert.equal(counts.v2Scenarios, 1);

  assert.deepEqual(
    milestones.map((m) => m.id),
    ["D0", "D1", "D2", "D3", "D4", "D5"],
  );
  assert.equal(milestones.find((m) => m.id === "D2")?.state, "gated");
  assert.equal(milestones.find((m) => m.id === "D5")?.state, "gated");
  assert.ok(milestones.find((m) => m.id === "D5")?.cliCommand.includes("--allow-unvalidated-what-if"));
});
