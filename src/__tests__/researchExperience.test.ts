import test from "node:test";
import assert from "node:assert/strict";
import {
  destinations,
  workflows,
  routeHref,
  workspaceViews,
} from "../utils/workflow.ts";
import {
  comparisonCsv,
  pairFor,
  pairedPhases,
  phaseSeries,
} from "../utils/trajectoryComparison.ts";
import type { ScenarioItem } from "../types.ts";

test("the six workspaces expose every original view exactly once and keep stable URLs", () => {
  assert.equal(Object.keys(workspaceViews).length, 6);
  const keys = destinations.map((d) => d.key);
  assert.equal(keys.length, new Set(keys).size);
  assert.deepEqual(
    keys.slice().sort(),
    Object.values(workflows)
      .flatMap((g) => Object.keys(g))
      .sort(),
  );
  assert.equal(
    routeHref("controlled", "mode=ladder"),
    "#/generate/controlled?mode=ladder",
  );
  assert.equal(routeHref("overview"), "#/home/overview");
  assert.equal(routeHref("discovery"), "#/inspect/discovery");
  assert.equal(routeHref("pdf-reports"), "#/output/reports");
  assert.equal(routeHref("simulation-lab"), "#/analyze/simulation-lab");
  assert.equal(routeHref("compare"), "#/inspect/compare");
});
function scenario(id: string, year: number, value: number) {
  return {
    id,
    generation_method: "controlled",
    status: "validated",
    assembled_data: {
      trajectory: {
        phases: [
          {
            phase_id: "stabilization",
            year: year + 7,
            flashpoint_risk: { value: 0.5, low: 0.4, high: 0.6 },
          },
          {
            phase_id: "baseline",
            year,
            flashpoint_risk: { value, low: 0, high: 1 },
          },
        ],
      },
    },
  } as unknown as ScenarioItem;
}
test("comparison aligns phase IDs, preserves zero and years, and reverses deltas on swap", () => {
  const a = scenario("a", 2026, 0),
    b = scenario("b", 2031, 0.34);
  const rows = pairedPhases(a, b, "flashpoint_risk");
  assert.equal(rows.length, 5);
  assert.equal(rows[0].a.value, 0);
  assert.equal(rows[0].a.year, 2026);
  assert.equal(rows[0].b.year, 2031);
  assert.equal(rows[0].delta, 0.34);
  assert.equal(rows[1].delta, null);
  assert.equal(rows[4].delta, 0);
  assert.equal(pairedPhases(b, a, "flashpoint_risk")[0].delta, -0.34);
});
test("invalid bands, duplicate phases and unavailable scores never become zeros", () => {
  const s = scenario("a", 2026, 1.5);
  const phases = s.assembled_data.trajectory!.phases;
  phases[0].flashpoint_risk.low = 0.7;
  assert.equal(phaseSeries(s, "flashpoint_risk")[4].low, null);
  assert.equal(phaseSeries(s, "flashpoint_risk")[0].value, null);
  phases.push(phases[0]);
  assert.equal(phaseSeries(s, "flashpoint_risk")[4].value, null);
  assert.ok(
    phaseSeries(undefined, "flashpoint_risk").every((p) => p.value === null),
  );
});
test("explicit missing scenario links never silently select a different scenario", () => {
  const a = scenario("a", 2026, 0),
    b = scenario("b", 2030, 0.6);
  assert.deepEqual(pairFor([a, b], "b", null), { a: b, b: a });
  assert.equal(pairFor([a], null, null).b, undefined);
  assert.equal(pairFor([a, b], "missing", "b").a, undefined);
  assert.equal(pairFor([], null, null).a, undefined);
});
test("comparison export escapes identifiers and leaves missing cells blank", () => {
  const lines = comparisonCsv(
    scenario("=test", 2026, 0),
    scenario('a,"b', 2030, 0.6),
    "flashpoint_risk",
  ).split("\r\n");
  assert.equal(lines.length, 6);
  assert.ok(lines[1].startsWith(`"'=test","a,""b"`));
  assert.ok(lines[1].endsWith(",2026,2030,0,0,1,0.6,0,1,0.6"));
  assert.ok(lines[2].endsWith(',"catalyst",,,,,,,,,'));
});
