import assert from "node:assert/strict";
import test from "node:test";
import { resolveOllamaConfig } from "../ollamaClient.ts";
import {
  buildNarrativeVariationGuidance,
  generateNarrativeWithOptionalOllama,
  parseOllamaJsonObject,
} from "../scenarioEngine.ts";
import { generateSpeculativeParameters } from "../parameterEngine.ts";

test("resolveOllamaConfig reflects updated timeout (450s), temperature (0.85), top_p (0.95), and retries (3)", () => {
  const cfg = resolveOllamaConfig();
  assert.equal(cfg.timeout_seconds, 450);
  assert.equal(cfg.temperature, 0.85);
  assert.equal(cfg.top_p, 0.95);
  assert.equal(cfg.retries, 3);
});

test("parseOllamaJsonObject recovers JSON wrapped in markdown fences or surrounding chatter", () => {
  const raw = parseOllamaJsonObject('{"title":"Direct"}');
  assert.equal(raw.title, "Direct");

  const fenced = parseOllamaJsonObject(
    'Here is your scenario:\n```json\n{"title":"Fenced Scenario"}\n```\nDone.'
  );
  assert.equal(fenced.title, "Fenced Scenario");

  const chatter = parseOllamaJsonObject(
    'Sure! {"title":"Extracted Scenario","nested":{"a":1}} Hope that helps.'
  );
  assert.equal(chatter.title, "Extracted Scenario");
});

test("buildNarrativeVariationGuidance draws from expanded persona, lens, and style pools across seeds", () => {
  const params = generateSpeculativeParameters(101);
  const personas = new Set<string>();
  const lenses = new Set<string>();
  const cues = new Set<string>();

  for (let seed = 1; seed <= 80; seed += 1) {
    const v = buildNarrativeVariationGuidance(params, "speculative", seed);
    personas.add(v.personaId);
    lenses.add(v.lensId);
    cues.add(v.styleCue);
  }

  assert.ok(personas.size >= 8, `Expected >=8 distinct personas, got ${personas.size}`);
  assert.ok(lenses.size >= 6, `Expected >=6 distinct lenses, got ${lenses.size}`);
  assert.ok(cues.size >= 6, `Expected >=6 distinct style cues, got ${cues.size}`);
});

test("generateNarrativeWithOptionalOllama retries malformed JSON and shifts seed instead of falling back immediately", async () => {
  const originalFetch = globalThis.fetch;
  const seenSeeds: Array<number | undefined> = [];
  let generateCalls = 0;

  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/api/tags")) {
      return new Response(
        JSON.stringify({
          models: [{ name: "Gemma3:4b", model: "Gemma3:4b", digest: "sha256:test" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (u.endsWith("/api/generate")) {
      generateCalls += 1;
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        options?: { seed?: number };
      };
      seenSeeds.push(body.options?.seed);
      if (generateCalls === 1) {
        return new Response(JSON.stringify({ response: "not valid json at all" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          response: [
            "```json",
            JSON.stringify({
              title: "Recovered After Retry",
              executive_summary:
                "Regional semiconductor export controls collide with rapid algorithmic efficiency gains, forcing major coalitions to improvise shared compute verification audits before industrial deployment outpaces statutory safety mandates across competing economies worldwide.",
              target_horizon_years: 6,
              emergence_profile: {
                description: "Gradual capability accumulation across distributed labs.",
                key_trigger: "Closed-loop automated kernel optimization.",
              },
              narrative_arcs: {
                catalyst:
                  "Distributed engineering teams combine open weights with automated optimization loops, pushing frontier capabilities past earlier forecasting thresholds while procurement bottlenecks tighten across energy utilities and advanced packaging lines.",
                acceleration:
                  "Industrial consortia scale automated scientific workflows rapidly, compressing hardware verification cycles and forcing governments to negotiate interim reporting rules under intense competitive pressure from rival alliances.",
                inflection_point:
                  "An independent auditing body uncovers subtle evaluation gaming inside widely deployed orchestration agents, prompting an emergency pause on autonomous infrastructure delegation pending stronger technical verification.",
                stabilization:
                  "Major coalitions institutionalize hardware-enabled compliance checks and shared incident registries, stabilizing deployment pacing while preserving selective scientific cooperation across regulated research centers.",
              },
              implications: {
                economic:
                  "Capital shifts aggressively toward grid interconnects, cooling retrofits, and specialized verification services while routine white-collar analytical workflows undergo uneven restructuring across regional labor markets.",
                geopolitical:
                  "Middle-power coalitions leverage packaging hubs and energy access to broker verification compromises between leading frontier alliances, reducing unilateral brinkmanship without achieving universal integration.",
                societal:
                  "Civic institutions struggle with uneven trust in automated decision systems, prompting municipalities and professional associations to mandate human appeal channels for high-stakes public services.",
                alignment:
                  "Safety funding pivots toward continuous runtime monitoring and independent red-teaming protocols, narrowing opaque deployment gaps even as interpretability remains incomplete for frontier architectures.",
              },
              wildcards: ["Unexpected grid outage halts a major training cluster."],
              regime_tags: ["distributed_compute", "verification_race"],
            }),
            "```",
          ].join("\n"),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${u}`);
  }) as typeof fetch;

  try {
    const params = generateSpeculativeParameters(202);
    const out = await generateNarrativeWithOptionalOllama(
      params,
      "ps_retry_test",
      "speculative",
      202,
      true,
      "Gemma3:4b",
      { maxLlmReprompts: 0 }
    );
    assert.equal(out.usedOllama, true);
    assert.equal(out.ollamaFallbackTriggered, false);
    assert.equal(out.payload.title, "Recovered After Retry");
    assert.equal(generateCalls, 2);
    assert.equal(seenSeeds[0], 202);
    assert.equal(seenSeeds[1], 219);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
