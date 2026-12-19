import { getInstalledOllamaModelDigest, resolveOllamaConfig } from "../server/ollamaClient.ts";
import { executeExperimentStateless } from "../server/pipelineStateless.ts";
import type { GenerationMethod } from "../server/types.ts";

function parseArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const eq = process.argv.find((a) => a.startsWith(prefix));
  if (eq) return eq.slice(prefix.length);
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith("--")) {
    return process.argv[idx + 1];
  }
  return undefined;
}

interface RunStats {
  label: string;
  elapsedSeconds: number;
  count: number;
  firstPassFailures: number;
  firstPassFailureRatePct: number;
  paddedSummaryCount: number;
  paddedSummarySharePct: number;
  llmRepromptSummaryCount: number;
  boilerplateRatePct: number;
  boilerplateLimitPct: number | null;
  gateState: string;
  ollamaFallbacks: number;
}

function summarizeRun(
  label: string,
  elapsedMs: number,
  result: Awaited<ReturnType<typeof executeExperimentStateless>>
): RunStats {
  const count = result.scenarios.length || 1;
  const firstPassFailures = result.scenarios.filter(
    (s) => s.assembled_data.validation.raw_first_pass_passed === false
  ).length;
  const paddedSummaryCount = result.scenarios.filter(
    (s) => s.assembled_data.validation.repair_sources?.executive_summary === "template_padding"
  ).length;
  const llmRepromptSummaryCount = result.scenarios.filter(
    (s) => s.assembled_data.validation.repair_sources?.executive_summary === "llm_reprompt"
  ).length;
  const ollamaFallbacks = result.scenarios.filter(
    (s) => Boolean(s.assembled_data.provenance?.ollama_fallback_triggered)
  ).length;
  const pct = (n: number) => Math.round((n / count) * 1000) / 10;

  return {
    label,
    elapsedSeconds: Math.round((elapsedMs / 1000) * 10) / 10,
    count: result.scenarios.length,
    firstPassFailures,
    firstPassFailureRatePct: pct(firstPassFailures),
    paddedSummaryCount,
    paddedSummarySharePct: pct(paddedSummaryCount),
    llmRepromptSummaryCount,
    boilerplateRatePct: result.diagnostic_gate.metrics.boilerplate_rate_pct ?? 0,
    boilerplateLimitPct: result.diagnostic_gate.thresholds.max_boilerplate_rate_pct ?? null,
    gateState: result.diagnostic_gate.publication_state,
    ollamaFallbacks,
  };
}

async function main(): Promise<void> {
  const cfg = resolveOllamaConfig();
  const model = parseArg("model") || cfg.pipeline_default_model;
  const count = Math.max(1, Math.trunc(Number(parseArg("count") || 5)));
  const seed = Math.trunc(Number(parseArg("seed") || 42));
  const rawMethod = parseArg("method") || "speculative";
  const method: GenerationMethod =
    rawMethod === "evidence_based" ? "evidence_based" : "speculative";
  const tempRaw = parseArg("temperature");
  const temperature = tempRaw !== undefined && Number.isFinite(Number(tempRaw))
    ? Number(tempRaw)
    : cfg.temperature;

  const probe = await getInstalledOllamaModelDigest(model, 2500);
  if (!probe.reachable) {
    console.error(
      `Ollama is not reachable for model "${model}" at ${cfg.host}: ${probe.error ?? "unreachable"}.`
    );
    process.exit(1);
  }

  console.log(
    `Comparing repair methods: model=${model}, count=${count}, seed=${seed}, method=${method}, temperature=${temperature}`
  );
  console.log("Running BEFORE (max_llm_reprompts=0)...");
  const beforeStart = Date.now();
  const before = await executeExperimentStateless({
    name: `Compare Before · ${model} · Seed ${seed}`,
    generation_method: method,
    count,
    random_seed: seed,
    signals: [],
    use_ollama: true,
    model,
    temperature,
    max_llm_reprompts: 0,
  });
  const beforeStats = summarizeRun("before (reprompt=0)", Date.now() - beforeStart, before);

  console.log("Running AFTER (max_llm_reprompts=1)...");
  const afterStart = Date.now();
  const after = await executeExperimentStateless({
    name: `Compare After · ${model} · Seed ${seed}`,
    generation_method: method,
    count,
    random_seed: seed,
    signals: [],
    use_ollama: true,
    model,
    temperature,
    max_llm_reprompts: 1,
  });
  const afterStats = summarizeRun("after (reprompt=1)", Date.now() - afterStart, after);

  console.log("\nResults:");
  for (const row of [beforeStats, afterStats]) {
    console.log(
      [
        `  [${row.label}]`,
        `elapsed=${row.elapsedSeconds}s`,
        `first_pass_fail=${row.firstPassFailures}/${row.count} (${row.firstPassFailureRatePct}%)`,
        `padded_summary=${row.paddedSummaryCount}/${row.count} (${row.paddedSummarySharePct}%)`,
        `llm_reprompt_summary=${row.llmRepromptSummaryCount}/${row.count}`,
        `boilerplate_rate=${row.boilerplateRatePct}%` +
          (row.boilerplateLimitPct !== null ? ` (limit ${row.boilerplateLimitPct}%)` : ""),
        `gate=${row.gateState}`,
        `fallbacks=${row.ollamaFallbacks}`,
      ].join(" | ")
    );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
