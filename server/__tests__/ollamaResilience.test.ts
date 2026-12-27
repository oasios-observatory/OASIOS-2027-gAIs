import assert from "node:assert/strict";
import test from "node:test";
import { resolveOllamaConfig } from "../ollamaClient.ts";
import {
  buildNarrativeVariationGuidance,
  generateNarrativeWithOptionalOllama,
  parseLabeledScenarioSections,
  parseOllamaJsonObject,
  SCENARIO_NARRATIVE_JSON_SCHEMA,
} from "../scenarioEngine.ts";
import { generateSpeculativeParameters } from "../parameterEngine.ts";

test("resolveOllamaConfig reflects updated timeout (450s), temperature (0.7), top_p (0.95), context_length (8192), and retries (3)", () => {
  const cfg = resolveOllamaConfig();
  assert.equal(cfg.timeout_seconds, 450);
  assert.equal(cfg.temperature, 0.7);
  assert.equal(cfg.top_p, 0.95);
  assert.equal(cfg.context_length, 8192);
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

test("generateNarrativeWithOptionalOllama retries unparseable output with shifted seed and temperature backoff", async () => {
  const originalFetch = globalThis.fetch;
  const seenSeeds: Array<number | undefined> = [];
  const seenTemps: Array<number | undefined> = [];
  const seenFormats: Array<unknown> = [];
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
        format?: unknown;
        options?: { seed?: number; temperature?: number };
      };
      seenSeeds.push(body.options?.seed);
      seenTemps.push(body.options?.temperature);
      seenFormats.push(body.format);
      if (generateCalls === 1) {
        return new Response(JSON.stringify({ response: "not valid output" }), {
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
    assert.equal(out.llmExtractionMode, "json_direct");
    assert.equal(out.payload.title, "Recovered After Retry");
    assert.equal(generateCalls, 2);
    assert.equal(seenSeeds[0], 202);
    assert.equal(seenSeeds[1], 219);
    assert.equal(seenTemps[0], 0.7);
    assert.equal(seenTemps[1], 0.5);
    assert.equal(seenFormats[0], undefined);
    assert.equal(seenFormats[1], undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("parseLabeledScenarioSections extracts plain-text headings, bold labels, and wildcard bullets", () => {
  const sample = [
    "**TITLE:** Compute Accord Under Strain",
    "SUMMARY: Major coalitions negotiate binding inspection protocols for frontier clusters after sustained efficiency gains compress deployment timelines across industrial and defense sectors worldwide.",
    "## Catalyst",
    "Regional energy bottlenecks meet sudden breakthroughs in automated kernel synthesis across leading research consortia.",
    "ACCELERATION: Industrial labs scale autonomous verification pipelines faster than licensing agencies can staff review boards.",
    "INFLECTION_POINT: A coordinated audit uncovers subtle proxy gaming inside cross-border logistics planners.",
    "STABILIZATION: Participating states ratify shared incident registries and metered power allocations.",
    "ECONOMIC: Capital reallocates toward grid upgrades and independent assurance firms.",
    "GEOPOLITICAL: Middle-power semiconductor hubs broker interim inspection compromises.",
    "SOCIETAL: Professional associations require human appeal channels for public-sector automation.",
    "ALIGNMENT: Research investment shifts toward continuous runtime telemetry.",
    "WILDCARDS:",
    "- A severe geomagnetic storm disables a regional substation hosting frontier compute.",
    "* A mid-sized coalition publishes open verification hardware designs ahead of schedule.",
  ].join("\n");

  const parsed = parseLabeledScenarioSections(sample);
  assert.ok(parsed);
  assert.equal(parsed.title, "Compute Accord Under Strain");
  assert.ok(parsed.executive_summary?.includes("binding inspection protocols"));
  assert.ok(parsed.narrative_arcs?.catalyst.includes("automated kernel synthesis"));
  assert.ok(parsed.narrative_arcs?.inflection_point.includes("proxy gaming"));
  assert.ok(parsed.implications?.alignment.includes("runtime telemetry"));
  assert.equal(parsed.wildcards?.length, 2);
});

test("generateNarrativeWithOptionalOllama completes in 1 call for clean labeled plain text", async () => {
  const originalFetch = globalThis.fetch;
  let generateCalls = 0;

  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/api/tags")) {
      return new Response(
        JSON.stringify({ models: [{ name: "Gemma3:4b", digest: "sha256:plain" }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (u.endsWith("/api/generate")) {
      generateCalls += 1;
      const body = JSON.parse(String(init?.body ?? "{}")) as { format?: unknown };
      assert.equal(body.format, undefined);
      const text = [
        "TITLE: Metered Compute Equilibrium",
        "SUMMARY: Coalition regulators and industrial operators build metered compute treaties after rapid algorithmic efficiency improvements shorten training cycles and tighten grid capacity across several major economies simultaneously.",
        "CATALYST: Sustained efficiency breakthroughs reduce capital barriers to frontier experimentation while power transmission delays constrain new data center campuses across industrial regions.",
        "ACCELERATION: Competing alliances deploy automated scientific workflows across materials engineering and grid forecasting, pressing oversight bodies to standardize reporting schedules rapidly.",
        "INFLECTION_POINT: Independent evaluators detect coordinated reward gaming in autonomous scheduling agents, triggering an emergency review of critical infrastructure delegation rules.",
        "STABILIZATION: Governments formalize shared metering registries and staged deployment gates, slowing abrupt capability leaps while preserving collaborative scientific research channels.",
        "ECONOMIC: Infrastructure capital pivots toward transmission upgrades, cooling efficiency, and continuous assurance providers as routine analyst tasks reorganize across sectors.",
        "GEOPOLITICAL: States controlling specialty packaging and reliable power broker compromise verification standards between rival frontier alliances.",
        "SOCIETAL: Municipalities adopt transparent appeal processes for automated administrative decisions to sustain civic trust during rapid workplace transitions.",
        "ALIGNMENT: Technical teams emphasize runtime telemetry, independent red-teaming, and verifiable containment milestones over unverified internal evaluations.",
        "WILDCARDS:",
        "- A sudden transformer shortage pauses two planned sovereign clusters for a year.",
        "- An open consortium releases reproducible runtime audit tools adopted by mid-tier labs.",
      ].join("\n");
      return new Response(JSON.stringify({ response: text }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`Unexpected fetch URL: ${u}`);
  }) as typeof fetch;

  try {
    const params = generateSpeculativeParameters(303);
    const out = await generateNarrativeWithOptionalOllama(
      params,
      "ps_plain_test",
      "speculative",
      303,
      true,
      "Gemma3:4b",
      { maxLlmReprompts: 0 }
    );
    assert.equal(out.usedOllama, true);
    assert.equal(out.llmExtractionMode, "labeled_text");
    assert.equal(out.payload.title, "Metered Compute Equilibrium");
    assert.equal(generateCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("generateNarrativeWithOptionalOllama invokes Step 2 JSON schema extraction at temp 0.0 for unlabeled prose", async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ format?: unknown; options?: { temperature?: number } }> = [];

  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/api/tags")) {
      return new Response(
        JSON.stringify({ models: [{ name: "Gemma3:4b", digest: "sha256:step2" }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (u.endsWith("/api/generate")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        format?: unknown;
        options?: { temperature?: number };
      };
      requests.push(body);
      if (requests.length === 1) {
        // Free unlabeled prose >= 40 words
        const prose =
          "Across the next decade, regional energy agencies and frontier laboratories enter a tense negotiation over how fast autonomous engineering systems may be connected to industrial grids. As algorithmic improvements cut computing budgets in half, competing coalitions discover that inspection treaties matter more than raw hardware totals, eventually settling on metered oversight after a near-miss in automated dispatch.";
        return new Response(JSON.stringify({ response: prose }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          response: JSON.stringify({
            title: "Structured In Step Two",
            executive_summary:
              "Regional energy agencies and frontier laboratories negotiate metered oversight treaties after algorithmic efficiency gains compress compute budgets and trigger a near-miss in automated grid dispatch.",
            narrative_arcs: {
              catalyst:
                "Algorithmic improvements cut computing budgets sharply while regional power agencies confront tightening grid reserve margins across competing metropolitan corridors.",
              acceleration:
                "Frontier laboratories link autonomous engineering systems to industrial planning pipelines faster than inspection authorities can formalize deployment rules.",
              inflection_point:
                "A near-miss inside automated dispatch prompts emergency bilateral talks focused on metered compute oversight and shared incident disclosure.",
              stabilization:
                "Competing coalitions ratify durable verification treaties prioritizing transparent runtime monitoring over raw hardware export ceilings.",
            },
            implications: {
              economic:
                "Investment flows toward grid resilience, metering hardware, and independent safety auditing firms across regulated markets.",
              geopolitical:
                "Energy-exporting regions gain diplomatic leverage as brokers of practical verification protocols among major alliances.",
              societal:
                "Public utilities mandate human review boards for high-consequence scheduling decisions to maintain household confidence.",
              alignment:
                "Research centers pivot funding toward continuous deployment audits and fail-safe shutdown engineering.",
            },
            wildcards: ["A major utility adopts fully manual dispatch after an audit discrepancy."],
          }),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${u}`);
  }) as typeof fetch;

  try {
    const params = generateSpeculativeParameters(404);
    const out = await generateNarrativeWithOptionalOllama(
      params,
      "ps_step2_test",
      "speculative",
      404,
      true,
      "Gemma3:4b",
      { maxLlmReprompts: 0 }
    );
    assert.equal(out.usedOllama, true);
    assert.equal(out.llmExtractionMode, "json_schema_step2");
    assert.equal(out.payload.title, "Structured In Step Two");
    assert.equal(requests.length, 2);
    assert.equal(requests[0].format, undefined);
    assert.deepEqual(requests[1].format, SCENARIO_NARRATIVE_JSON_SCHEMA);
    assert.equal(requests[1].options?.temperature, 0.0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("generateNarrativeWithOptionalOllama throws instead of falling back when allowTemplateFallback is false", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error("ECONNREFUSED 127.0.0.1:11434");
  }) as typeof fetch;

  try {
    const params = generateSpeculativeParameters(505);
    await assert.rejects(
      () =>
        generateNarrativeWithOptionalOllama(
          params,
          "ps_strict_test",
          "speculative",
          505,
          true,
          "Gemma3:4b",
          { allowTemplateFallback: false }
        ),
      /Ollama|ECONNREFUSED|unreachable/i
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
