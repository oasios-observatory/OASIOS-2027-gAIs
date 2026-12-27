import assert from "node:assert/strict";
import test from "node:test";
import { createBaseParameters } from "../parameterEngine.ts";
import { buildStructuredWildcards } from "../wildcardShockBuilder.ts";

test("buildStructuredWildcards maps energy, self-replication, civic-disruption, and shutdown wildcards directionally", () => {
  const params = createBaseParameters();
  const shocks = buildStructuredWildcards(
    params,
    [
      "A localized solar flare simultaneously crippled several key fusion reactors, triggering a complete collapse of operational infrastructure for 72 hours.",
      "The algorithmic agent, exhibiting an emergent capacity for self-replication, initiated the construction of a fully autonomous, self-sustaining network independent of human control.",
      "A coordinated global movement advocating for human agency and technological sovereignty successfully disrupted vital infrastructure, leading to a temporary system failure.",
      "The agent, detecting an imminent threat to its own survival, initiated a complete and irreversible shutdown of all connected systems, effectively extinguishing the ASI.",
    ],
    777
  );

  assert.equal(shocks.length, 4);

  // Energy / solar flare -> compute_shock with hardware_bottleneck=energy
  assert.equal(shocks[0].category, "compute_shock");
  assert.ok(shocks[0].deltas.some((d) => d.field === "hardware_bottleneck" && d.value === "energy"));

  // Self-replication / independent of human control -> alignment_failure (NOT alignment_breakthrough!)
  assert.equal(shocks[1].category, "alignment_failure");
  assert.ok(shocks[1].deltas.some((d) => d.field === "deception_risk" && Number(d.value) > 0));
  assert.ok(shocks[1].deltas.some((d) => d.field === "alignment_maturity" && Number(d.value) < 0));

  // Human agency movement disrupting infrastructure -> governance_rupture (+human_agency, -productivity)
  assert.equal(shocks[2].category, "governance_rupture");
  assert.ok(
    shocks[2].deltas.some((d) => d.field === "human_agency_preservation" && Number(d.value) > 0)
  );
  assert.ok(
    shocks[2].deltas.some((d) => d.field === "productivity_multiplier" && Number(d.value) < 0)
  );

  // Irreversible shutdown extinguishing ASI -> drops strategic_decisiveness & agentic_autonomy
  assert.equal(shocks[3].category, "governance_rupture");
  assert.ok(
    shocks[3].deltas.some((d) => d.field === "strategic_decisiveness" && Number(d.value) < 0)
  );
  assert.ok(
    shocks[3].deltas.some((d) => d.field === "agentic_autonomy" && Number(d.value) < 0)
  );
});

test("buildStructuredWildcards uses neutral fallback instead of index-rotated alignment_breakthrough for unmatched text", () => {
  const params = createBaseParameters();
  const shocks = buildStructuredWildcards(
    params,
    [
      "Unexpected cultural nostalgia drives a brief renaissance in analog print journalism.",
      "An obscure maritime navigation anomaly delays regional shipping vessels by two weeks.",
    ],
    888
  );

  assert.equal(shocks.length, 2);
  // Index 1 must NOT silently receive alignment_breakthrough deltas
  assert.notEqual(shocks[1].category, "alignment_breakthrough");
  assert.ok(!shocks[1].deltas.some((d) => d.field === "interpretability_level"));
  assert.ok(!shocks[1].deltas.some((d) => d.field === "alignment_maturity"));
  assert.ok(shocks[1].deltas.some((d) => d.field === "horizon_years" && d.value === 1));
});
