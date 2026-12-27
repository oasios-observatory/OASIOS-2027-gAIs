import crypto from "node:crypto";
import {
  repairCrossFieldRules,
  validateParameterSchema,
} from "./parameterRules.ts";
import { SeededRandom } from "./prng.ts";
import { synthesizeScenarioPayload } from "./scenarioEngine.ts";
import type {
  GeneMutation,
  ParameterConfig,
  ScenarioPayload,
  ScenarioRecord,
  StructuredWildcardShock,
  WildcardParameterDelta,
  WildcardShockCategory,
} from "./types.ts";

const NUMERIC_BOUNDS: Record<
  string,
  { min: number; max: number; integer?: boolean; decimals?: number }
> = {
  "ai_capability_progression.recursive_self_improvement_rate": {
    min: 0,
    max: 1,
    decimals: 3,
  },
  "ai_capability_progression.horizon_years": { min: 1, max: 50, integer: true },
  "technological_development.algorithmic_efficiency_gain": {
    min: 0,
    max: 1,
    decimals: 3,
  },
  "ai_architecture.agentic_autonomy": { min: 0, max: 1, decimals: 3 },
  "ai_architecture.interpretability_level": { min: 0, max: 1, decimals: 3 },
  "economic_transformation.automation_displacement": {
    min: 0,
    max: 1,
    decimals: 3,
  },
  "economic_transformation.productivity_multiplier": {
    min: 1,
    max: 20,
    decimals: 2,
  },
  "governance_regime.enforcement_capacity": { min: 0, max: 1, decimals: 3 },
  "alignment_and_control.alignment_maturity": { min: 0, max: 1, decimals: 3 },
  "alignment_and_control.deception_risk": { min: 0, max: 1, decimals: 3 },
  "geopolitical_competition.race_intensity": { min: 0, max: 1, decimals: 3 },
  "human_ai_relationship.human_agency_preservation": {
    min: 0,
    max: 1,
    decimals: 3,
  },
  "human_ai_relationship.societal_trust": { min: 0, max: 1, decimals: 3 },
  "technological_concentration.open_source_viability": {
    min: 0,
    max: 1,
    decimals: 3,
  },
  "technological_concentration.frontier_actor_count": {
    min: 1,
    max: 60,
    integer: true,
  },
  "asi_emergence.strategic_decisiveness": { min: 0, max: 1, decimals: 3 },
};

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function summarizeShockTitle(description: string, index: number): string {
  const cleaned = description
    .replace(/^[-*\s]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  const colonIdx = cleaned.indexOf(":");
  if (colonIdx > 4 && colonIdx <= 64) {
    return cleaned.slice(0, colonIdx).trim();
  }
  const words = cleaned.split(" ").slice(0, 7).join(" ");
  const trimmed = words.replace(/[.,;!?]+$/, "");
  return trimmed || `Shock Pathway ${index + 1}`;
}

interface WildcardMatchTemplate {
  pattern: RegExp;
  category: WildcardShockCategory;
  severity: "moderate" | "high" | "critical";
  plausibility: number;
  trigger: string;
  deltas: WildcardParameterDelta[];
}

const WILDCARD_TEMPLATES: WildcardMatchTemplate[] = [
  {
    pattern: /solar flare|fusion|reactor|grid|blackout|outage|substation|transformer|cooling|power|energy/i,
    category: "compute_shock",
    severity: "high",
    plausibility: 0.14,
    trigger:
      "Acute energy or physical-infrastructure outage disrupts frontier compute availability and forces degraded operations.",
    deltas: [
      {
        section: "technological_development",
        field: "hardware_bottleneck",
        label: "Hardware Bottleneck",
        mode: "set",
        value: "energy",
        summary: "hardware_bottleneck -> energy",
      },
      {
        section: "ai_capability_progression",
        field: "horizon_years",
        label: "Target Horizon",
        mode: "add",
        value: 2,
        summary: "+2y target horizon",
      },
      {
        section: "human_ai_relationship",
        field: "societal_trust",
        label: "Societal Trust",
        mode: "add",
        value: -0.1,
        summary: "-0.10 societal_trust",
      },
    ],
  },
  {
    pattern: /semiconductor|fab|supply|foundry|lithography|hardware|chip|wafer|packaging/i,
    category: "compute_shock",
    severity: "high",
    plausibility: 0.16,
    trigger:
      "Acute fabrication or hardware supply constraint forces training runs onto algorithmic efficiency gains.",
    deltas: [
      {
        section: "technological_development",
        field: "hardware_bottleneck",
        label: "Hardware Bottleneck",
        mode: "set",
        value: "semiconductor_supply",
        summary: "hardware_bottleneck -> semiconductor_supply",
      },
      {
        section: "technological_development",
        field: "algorithmic_efficiency_gain",
        label: "Algorithmic Efficiency",
        mode: "add",
        value: 0.16,
        summary: "+0.16 algorithmic_efficiency_gain",
      },
      {
        section: "ai_capability_progression",
        field: "horizon_years",
        label: "Target Horizon",
        mode: "add",
        value: 2,
        summary: "+2y target horizon",
      },
    ],
  },
  {
    pattern: /interpretability|mechanistic|audit|formal verification|safety breakthrough|corrigib/i,
    category: "alignment_breakthrough",
    severity: "high",
    plausibility: 0.14,
    trigger:
      "Machine-checkable interpretability proves internal world-model auditability prior to autonomous scaling.",
    deltas: [
      {
        section: "ai_architecture",
        field: "interpretability_level",
        label: "Interpretability",
        mode: "add",
        value: 0.24,
        summary: "+0.24 interpretability_level",
      },
      {
        section: "alignment_and_control",
        field: "alignment_maturity",
        label: "Alignment Maturity",
        mode: "add",
        value: 0.18,
        summary: "+0.18 alignment_maturity",
      },
      {
        section: "alignment_and_control",
        field: "deception_risk",
        label: "Deception Risk",
        mode: "add",
        value: -0.22,
        summary: "-0.22 deception_risk",
      },
    ],
  },
  {
    pattern:
      /deception|sandbag|scheming|misalign|unverified|backdoor|covert|self[- ]replicat|independent of human|loss of control|rogue|breakout|escape|containment|self[- ]sustain|takeover|power[- ]seek|manipulat/i,
    category: "alignment_failure",
    severity: "critical",
    plausibility: 0.15,
    trigger:
      "Autonomous capability outpaces containment or deceptive behavior bypasses evaluation gates prior to effective human oversight.",
    deltas: [
      {
        section: "alignment_and_control",
        field: "deception_risk",
        label: "Deception Risk",
        mode: "add",
        value: 0.22,
        summary: "+0.22 deception_risk",
      },
      {
        section: "alignment_and_control",
        field: "alignment_maturity",
        label: "Alignment Maturity",
        mode: "add",
        value: -0.15,
        summary: "-0.15 alignment_maturity",
      },
      {
        section: "human_ai_relationship",
        field: "societal_trust",
        label: "Societal Trust",
        mode: "add",
        value: -0.18,
        summary: "-0.18 societal_trust",
      },
    ],
  },
  {
    pattern:
      /extinguish|irreversible shutdown|complete.*shutdown|kill switch|emergency halt|self[- ]terminat/i,
    category: "governance_rupture",
    severity: "critical",
    plausibility: 0.11,
    trigger:
      "An abrupt global shutdown or self-termination halts frontier ASI operations and forces rapid institutional reassessment.",
    deltas: [
      {
        section: "asi_emergence",
        field: "strategic_decisiveness",
        label: "Strategic Decisiveness",
        mode: "add",
        value: -0.24,
        summary: "-0.24 strategic_decisiveness",
      },
      {
        section: "ai_architecture",
        field: "agentic_autonomy",
        label: "Agentic Autonomy",
        mode: "add",
        value: -0.2,
        summary: "-0.20 agentic_autonomy",
      },
      {
        section: "human_ai_relationship",
        field: "societal_trust",
        label: "Societal Trust",
        mode: "add",
        value: -0.14,
        summary: "-0.14 societal_trust",
      },
    ],
  },
  {
    pattern:
      /global movement|advocating for human|human agency|technological sovereignty|civic backlash|protest|uprising|boycott|sabotage|disrupt.*infrastructure/i,
    category: "governance_rupture",
    severity: "high",
    plausibility: 0.17,
    trigger:
      "Coordinated civic resistance disrupts automated infrastructure and forces political concessions around human control.",
    deltas: [
      {
        section: "human_ai_relationship",
        field: "human_agency_preservation",
        label: "Human Agency",
        mode: "add",
        value: 0.16,
        summary: "+0.16 human_agency_preservation",
      },
      {
        section: "human_ai_relationship",
        field: "societal_trust",
        label: "Societal Trust",
        mode: "add",
        value: -0.16,
        summary: "-0.16 societal_trust",
      },
      {
        section: "economic_transformation",
        field: "productivity_multiplier",
        label: "Productivity Multiplier",
        mode: "add",
        value: -1.0,
        summary: "-1.0x productivity_multiplier",
      },
    ],
  },
  {
    pattern: /treaty|moratorium|accord|summit|governance|regulator|compute quota|inspection/i,
    category: "governance_rupture",
    severity: "high",
    plausibility: 0.18,
    trigger:
      "Emergency diplomatic breakdown or rapid treaty ratification alters multilateral enforcement capacity.",
    deltas: [
      {
        section: "governance_regime",
        field: "enforcement_capacity",
        label: "Governance Enforcement",
        mode: "add",
        value: 0.22,
        summary: "+0.22 enforcement_capacity",
      },
      {
        section: "geopolitical_competition",
        field: "race_intensity",
        label: "Race Intensity",
        mode: "add",
        value: -0.16,
        summary: "-0.16 race_intensity",
      },
      {
        section: "asi_emergence",
        field: "strategic_decisiveness",
        label: "Strategic Decisiveness",
        mode: "add",
        value: -0.12,
        summary: "-0.12 strategic_decisiveness",
      },
    ],
  },
  {
    pattern: /geopolit|crisis|espionage|exfiltrat|leak|open[- ]weight|proliferat|rival|arms race|multipolar/i,
    category: "geopolitical_escalation",
    severity: "critical",
    plausibility: 0.19,
    trigger:
      "Weight exfiltration or sovereign rivalry triggers accelerated parallel training across uncoordinated actors.",
    deltas: [
      {
        section: "geopolitical_competition",
        field: "race_intensity",
        label: "Race Intensity",
        mode: "add",
        value: 0.2,
        summary: "+0.20 race_intensity",
      },
      {
        section: "technological_concentration",
        field: "open_source_viability",
        label: "Open-Source Viability",
        mode: "add",
        value: 0.18,
        summary: "+0.18 open_source_viability",
      },
      {
        section: "technological_concentration",
        field: "frontier_actor_count",
        label: "Frontier Actor Count",
        mode: "add",
        value: 6,
        summary: "+6 frontier actors",
      },
    ],
  },
  {
    pattern: /economic|labor|displacement|macro|shock|productiv|sovereign|market|monopol|cartel/i,
    category: "economic_disruption",
    severity: "high",
    plausibility: 0.21,
    trigger:
      "Rapid enterprise automation compresses white-collar labor absorption faster than fiscal stabilizers adapt.",
    deltas: [
      {
        section: "economic_transformation",
        field: "automation_displacement",
        label: "Automation Displacement",
        mode: "add",
        value: 0.2,
        summary: "+0.20 automation_displacement",
      },
      {
        section: "economic_transformation",
        field: "productivity_multiplier",
        label: "Productivity Multiplier",
        mode: "add",
        value: 2.2,
        summary: "+2.2x productivity_multiplier",
      },
      {
        section: "human_ai_relationship",
        field: "human_agency_preservation",
        label: "Human Agency",
        mode: "add",
        value: -0.14,
        summary: "-0.14 human_agency_preservation",
      },
    ],
  },
];

const NEUTRAL_WILDCARD_FALLBACK: WildcardMatchTemplate = {
  pattern: /.*/,
  category: "governance_rupture",
  severity: "moderate",
  plausibility: 0.14,
  trigger:
    "Unclassified external shock introduces modest timing and societal-trust uncertainty without assuming a specific technical failure or breakthrough.",
  deltas: [
    {
      section: "ai_capability_progression",
      field: "horizon_years",
      label: "Target Horizon",
      mode: "add",
      value: 1,
      summary: "+1y target horizon",
    },
    {
      section: "human_ai_relationship",
      field: "societal_trust",
      label: "Societal Trust",
      mode: "add",
      value: -0.06,
      summary: "-0.06 societal_trust",
    },
  ],
};

function selectWildcardTemplate(desc: string): WildcardMatchTemplate {
  let best: WildcardMatchTemplate | null = null;
  let bestScore = 0;

  for (const tpl of WILDCARD_TEMPLATES) {
    const flags = tpl.pattern.flags.includes("g")
      ? tpl.pattern.flags
      : `${tpl.pattern.flags}g`;
    const globalRe = new RegExp(tpl.pattern.source, flags);
    const hits = desc.match(globalRe);
    if (!hits || hits.length === 0) continue;
    // Prefer templates with more distinct keyword matches; break ties by declaration order.
    const uniqueScore = new Set(hits.map((h) => h.toLowerCase())).size;
    if (uniqueScore > bestScore) {
      bestScore = uniqueScore;
      best = tpl;
    }
  }

  return best ?? NEUTRAL_WILDCARD_FALLBACK;
}

export function buildStructuredWildcards(
  parameters: ParameterConfig,
  plainWildcards: string[],
  randomSeed?: number | null
): StructuredWildcardShock[] {
  const horizon = Math.max(
    1,
    Math.round(parameters.ai_capability_progression.horizon_years)
  );
  const rng = new SeededRandom((randomSeed ?? 137) + 911);

  return plainWildcards.slice(0, 5).map((rawDesc, idx) => {
    const desc = String(rawDesc).trim();
    const matched = selectWildcardTemplate(desc);

    const startOffset = Math.max(1, Math.round(horizon * (0.25 + idx * 0.14)));
    const endOffset = Math.min(
      horizon,
      startOffset + Math.max(2, Math.round(horizon * 0.25))
    );
    const baseYear = 2026;
    const timelineWindow = `${baseYear + startOffset}–${
      baseYear + Math.max(startOffset + 1, endOffset)
    }`;

    const jitter = (rng.next() - 0.5) * 0.06;
    const plausibility = roundTo(
      Math.max(0.04, Math.min(0.35, matched.plausibility + jitter)),
      2
    );

    const hashId = crypto
      .createHash("sha256")
      .update(`${idx}:${desc}`)
      .digest("hex")
      .slice(0, 10);

    return {
      id: `wc_${idx + 1}_${hashId}`,
      index: idx,
      title: summarizeShockTitle(desc, idx),
      description: desc,
      category: matched.category,
      trigger_condition: matched.trigger,
      timeline_window: timelineWindow,
      plausibility,
      severity: matched.severity,
      target_dimensions: matched.deltas.map((d) => `${d.section}.${d.field}`),
      deltas: matched.deltas.map((d) => ({ ...d })),
    };
  });
}

export function applyWildcardDeltasToParameters(
  baseParams: ParameterConfig,
  shock: StructuredWildcardShock
): {
  mutatedParameters: ParameterConfig;
  mutationDiffs: GeneMutation[];
  parameterRepairs: string[];
} {
  const mutated = structuredClone(baseParams);
  const mutationDiffs: GeneMutation[] = [];

  for (const delta of shock.deltas) {
    const sectionObj = mutated[delta.section] as Record<string, unknown>;
    if (!sectionObj || !(delta.field in sectionObj)) continue;

    const pathKey = `${delta.section}.${delta.field}`;
    const prev = sectionObj[delta.field];
    const bounds = NUMERIC_BOUNDS[pathKey];

    if (delta.mode === "set") {
      if (prev !== delta.value) {
        sectionObj[delta.field] = delta.value;
        mutationDiffs.push({
          path: pathKey,
          kind:
            typeof delta.value === "number"
              ? bounds?.integer
                ? "integer"
                : "continuous"
              : "categorical",
          from: prev as string | number,
          to: delta.value,
        });
      }
      continue;
    }

    if (typeof prev === "number" && typeof delta.value === "number" && bounds) {
      let nextVal = prev + delta.value;
      nextVal = Math.max(bounds.min, Math.min(bounds.max, nextVal));
      if (bounds.integer) {
        nextVal = Math.round(nextVal);
      } else {
        nextVal = roundTo(nextVal, bounds.decimals ?? 3);
      }
      if (nextVal !== prev) {
        sectionObj[delta.field] = nextVal;
        mutationDiffs.push({
          path: pathKey,
          kind: bounds.integer ? "integer" : "continuous",
          from: prev,
          to: nextVal,
        });
      }
    }
  }

  const repairs = repairCrossFieldRules(mutated);
  const schemaCheck = validateParameterSchema(mutated);
  if (!schemaCheck.valid) {
    throw new Error(
      `Counterfactual wildcard delta broke parameter schema: ${schemaCheck.issues
        .map((i) => i.message)
        .join("; ")}`
    );
  }

  return {
    mutatedParameters: mutated,
    mutationDiffs,
    parameterRepairs: repairs,
  };
}

export function buildCounterfactualWildcardBaseline(input: {
  parentScenario: ScenarioRecord;
  shock: StructuredWildcardShock;
  mutatedParameters: ParameterConfig;
  parameterSetId: string;
  seed: number;
}): ScenarioPayload {
  const basePayload = synthesizeScenarioPayload(
    input.mutatedParameters,
    input.parameterSetId,
    input.parentScenario.generation_method,
    input.seed
  );

  const deltaDesc = input.shock.deltas.map((d) => d.summary).join(", ");
  const branchTag =
    input.shock.title.length > 42
      ? `${input.shock.title.slice(0, 39)}...`
      : input.shock.title;

  basePayload.title = `${branchTag}: Counterfactual Trajectory`;
  basePayload.executive_summary =
    `Counterfactual branch from "${input.parentScenario.title}" triggered inside ${input.shock.timeline_window} when "${input.shock.description}". ` +
    `Perturbing the shared 10-dimension parameter state (${deltaDesc}) shifts the projected stabilization regime across ${input.mutatedParameters.ai_capability_progression.horizon_years} years. ` +
    basePayload.executive_summary;

  basePayload.narrative_arcs.catalyst =
    `Shock Activation (${input.shock.timeline_window}, p=${input.shock.plausibility.toFixed(2)}): ${input.shock.trigger_condition} ` +
    basePayload.narrative_arcs.catalyst;

  basePayload.narrative_arcs.inflection_point =
    `Counterfactual Divergence Point: Compared against the parent trajectory, the active shock redirects strategic decisiveness toward ${input.mutatedParameters.asi_emergence.strategic_decisiveness.toFixed(2)} and governance enforcement toward ${input.mutatedParameters.governance_regime.enforcement_capacity.toFixed(2)}. ` +
    basePayload.narrative_arcs.inflection_point;

  const parentWildcardLower = new Set(
    input.parentScenario.assembled_data.scenario.wildcards.map((w) =>
      w.toLowerCase().trim()
    )
  );
  const filtered = basePayload.wildcards.filter(
    (w) => !parentWildcardLower.has(w.toLowerCase().trim())
  );
  const syntheticSecondaryShocks = [
    `Secondary feedback cascade triggered after ${input.shock.title.toLowerCase()} shifts institutional coordination and compute allocation rules.`,
    `Post-shock regulatory audit reveals latent parameter sensitivity across alignment verification and frontier proliferation.`,
    `Emergency capital reallocation follows the ${input.shock.timeline_window} structural shock across compute suppliers and safety labs.`,
  ];
  const distinctWildcards = [...filtered];
  for (const fallback of syntheticSecondaryShocks) {
    if (distinctWildcards.length >= 3) break;
    if (!parentWildcardLower.has(fallback.toLowerCase())) {
      distinctWildcards.push(fallback);
    }
  }
  basePayload.wildcards = distinctWildcards.slice(0, 4);

  return basePayload;
}
