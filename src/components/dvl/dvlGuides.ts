import {
  isOllamaModelInstalled,
  type D1Response,
  type D2Response,
  type D3Response,
  type D4Response,
  type D5Response,
  type DvlMilestoneTab,
  type DvlStatusResponse,
  type SnapshotSummary,
} from "./dvlTypes";

export interface WizardStep {
  number: number;
  title: string;
  detail: string;
  status: "done" | "current" | "blocked" | "upcoming";
  command?: string;
  actionLabel?: string;
  actionTab?: DvlMilestoneTab;
}

export interface MilestoneGuide {
  id: DvlMilestoneTab;
  title: string;
  purpose: string;
  outputs: string;
  cliReference?: string;
  steps: WizardStep[];
}

export function buildMilestoneGuide(
  tab: DvlMilestoneTab,
  ctx: {
    status: DvlStatusResponse | null;
    snapshots: SnapshotSummary[];
    d1: D1Response | null;
    d2: D2Response | null;
    d2Model: string;
    d3: D3Response | null;
    d4: D4Response | null;
    d5: D5Response | null;
  },
): MilestoneGuide {
  const st = ctx.status;
  const completeSnaps = st?.d0.complete_snapshots ?? 0;
  const totalSnaps = st?.d0.snapshots_total ?? 0;
  const minWeeks = st?.d4.min_comparable_weeks ?? 12;
  const minCal = st?.d1.calibration_min_resolved ?? 30;
  const d1Resolved = st?.d1.v2_resolved ?? 0;
  const d1Total = st?.d1.v2_total ?? 0;
  const ollamaReachable = Boolean(ctx.d2?.ollama?.reachable ?? st?.d2.ollama?.reachable);
  const installedModels = ctx.d2?.ollama?.models ?? st?.d2.ollama?.models ?? [];
  const modelReady = ollamaReachable && isOllamaModelInstalled(installedModels, ctx.d2Model);
  const smokePass = Boolean(ctx.d2?.smoke_latest?.pass ?? st?.d2.smoke_latest?.pass);
  const d2Total = ctx.d2?.topics.length ?? st?.d2.total_topics ?? 0;
  const d2Approved = st?.d2.approved_topics ?? 0;
  const d3Total = ctx.d3?.hypotheses.length ?? st?.d3.total_hypotheses ?? 0;
  const d3Approved = st?.d3.approved ?? 0;
  const d3Resolved = st?.d3.resolved ?? 0;
  const d4Ok = (ctx.d4?.report?.status ?? st?.d4.latest_status) === "ok";
  const d4HasReport = Boolean(ctx.d4?.report ?? st?.d4.latest_status);
  const benchValid = Boolean(st?.d5.benchmark_valid);
  const d5FamilyCount = ctx.d5?.family?.scenarios.length ?? st?.d5.latest_family_count ?? 0;

  if (tab === "D0") {
    return {
      id: "D0",
      title: "How to build stable weekly snapshots",
      purpose:
        "Freezes each ISO week after the 24-hour grace period into a SHA-256 hash-verified JSON snapshot. Every downstream milestone (D1–D5) reads only from these immutable snapshots so late arrivals or feed edits cannot leak into past evaluations.",
      outputs: "data/dvl/snapshots/<YYYY-Www>.json",
      cliReference: "npm run start:local",
      steps: [
        {
          number: 1,
          title: "Preview feed health (safe, read-only)",
          detail: "Click Dry-Run Sync to verify enabled RSS/API feeds respond without modifying stored signals.",
          status: totalSnaps > 0 ? "done" : "current",
        },
        {
          number: 2,
          title: "Freeze an ISO week snapshot",
          detail: `Enter YYYY-Www (default ${st?.current_iso_week ?? "current week"}) and click Freeze Week. All ${st?.panel.core_sources ?? "core"} core sources must have synced ok before cutoff for "complete" status.`,
          status: completeSnaps > 0 ? "done" : totalSnaps > 0 ? "current" : "upcoming",
        },
        {
          number: 3,
          title: "Accumulate 12+ complete weeks",
          detail: `Currently ${completeSnaps}/${minWeeks} complete snapshots. Incomplete snapshots are preserved for auditing but excluded from D4 trend fits.`,
          status: completeSnaps >= minWeeks ? "done" : completeSnaps > 0 ? "current" : "upcoming",
        },
      ],
    };
  }

  if (tab === "D1") {
    return {
      id: "D1",
      title: "How to run pre-registered numerical forecasts",
      purpose:
        "Prevents hindsight bias by registering baseline predictions (last_value, historical_mean, beta_binomial) before a target ISO week opens, then resolving them automatically from the frozen target snapshot.",
      outputs: "data/dvl/dvl_forecast_registry.jsonl (append-only v2 ledger)",
      steps: [
        {
          number: 1,
          title: "Freeze at least one complete D0 snapshot",
          detail: "Forecast models need prior completed history before registration.",
          status: completeSnaps > 0 ? "done" : "blocked",
          actionLabel: completeSnaps === 0 ? "Go to D0" : undefined,
          actionTab: "D0",
        },
        {
          number: 2,
          title: "Register for an upcoming ISO week",
          detail: "Choose a future ISO week (after today's UTC date) and comma-separated categories, then click Register. Past weeks are rejected automatically.",
          status: d1Total > 0 ? "done" : completeSnaps > 0 ? "current" : "upcoming",
        },
        {
          number: 3,
          title: "Resolve once the target week closes",
          detail: "After freezing the target week's D0 snapshot and passing its UTC target date, click Resolve to lock actual outcomes.",
          status: d1Resolved > 0 ? "done" : d1Total > 0 ? "current" : "upcoming",
        },
        {
          number: 4,
          title: `Score & reach calibration threshold (${d1Resolved}/${minCal})`,
          detail: "Click Score to compute MAE, interval coverage, and skill against last_value and historical_mean baselines.",
          status: d1Resolved >= minCal ? "done" : d1Resolved > 0 ? "current" : "upcoming",
        },
      ],
    };
  }

  if (tab === "D2") {
    return {
      id: "D2",
      title: "How to discover weak-signal topics locally (no mock vectors)",
      purpose:
        "Clusters unclassified/emerging events from a frozen D0 snapshot using real multilingual embeddings served by local Ollama. A smoke benchmark enforces EN/SR/JA/ZH cosine separation margin >= 0.25 before topic proposals are allowed.",
      outputs: "data/dvl/topic_pool.jsonl · data/dvl/embedding_smoke_latest.json",
      cliReference: `ollama pull ${ctx.d2Model}`,
      steps: [
        {
          number: 1,
          title: "Start local Ollama server",
          detail: ollamaReachable
            ? `Ollama is reachable at ${ctx.d2?.ollama?.host ?? st?.d2.ollama?.host ?? "localhost"}.`
            : "Start Ollama on your machine (default http://127.0.0.1:11434) before running embeddings.",
          status: ollamaReachable ? "done" : "blocked",
          command: "ollama list",
        },
        {
          number: 2,
          title: `Install embedding model "${ctx.d2Model}"`,
          detail: modelReady
            ? `"${ctx.d2Model}" is installed and ready. Chat models like Gemma3:4b cannot substitute for multilingual embeddings.`
            : installedModels.length > 0
              ? `Installed models (${installedModels.join(", ")}) do not include "${ctx.d2Model}". Pull it to avoid HTTP 404 on /api/embed.`
              : `No models detected yet. Pull "${ctx.d2Model}" (~1.2 GB) and verify Ollama is >= 0.3.0.`,
          status: modelReady ? "done" : ollamaReachable ? "current" : "blocked",
          command: `ollama pull ${ctx.d2Model}`,
        },
        {
          number: 3,
          title: "Pass the multilingual smoke check",
          detail: smokePass
            ? `Passed (margin ${ctx.d2?.smoke_latest?.margin ?? st?.d2.smoke_latest?.margin} >= ${ctx.d2?.smoke_latest?.min_margin ?? 0.25}).`
            : "Click Check Embeddings to verify positive/negative cosine separation across EN/SR/JA/ZH pairs.",
          status: smokePass ? "done" : modelReady ? "current" : "upcoming",
          command: `npx tsx scripts/verify-embeddings.ts --model ${ctx.d2Model}`,
        },
        {
          number: 4,
          title: "Propose & review candidate clusters",
          detail: completeSnaps > 0
            ? "Pick a frozen D0 ISO week and click Propose Topics. Enter a Reviewer ID and decision reason to Approve or Reject (rejections stay in the ledger to suppress repeats)."
            : "Freeze a D0 snapshot first before proposing topics.",
          status: d2Approved > 0 ? "done" : d2Total > 0 || (smokePass && completeSnaps > 0) ? "current" : "upcoming",
          actionLabel: completeSnaps === 0 ? "Go to D0" : undefined,
          actionTab: "D0",
        },
      ],
    };
  }

  if (tab === "D3") {
    return {
      id: "D3",
      title: "How to review & resolve weekly hypotheses",
      purpose:
        "Turns weekly snapshot signals and approved D2 topics into falsifiable, numeric claims. Vague or duplicate claims are auto-rejected with reason codes; human edits create linked child versions without mutating originals.",
      outputs: "data/dvl/hypotheses.jsonl (append-only hash-chained ledger)",
      steps: [
        {
          number: 1,
          title: "Freeze a trigger snapshot (D0)",
          detail: "Hypothesis generation cites real signal IDs from the trigger week snapshot.",
          status: completeSnaps > 0 ? "done" : "blocked",
          actionLabel: completeSnaps === 0 ? "Go to D0" : undefined,
          actionTab: "D0",
        },
        {
          number: 2,
          title: "Generate candidate claims before target week opens",
          detail: "Select a Trigger week (frozen D0) and an upcoming Target week, then click Generate. Auto-rejected records remain auditable in the ledger.",
          status: d3Total > 0 ? "done" : completeSnaps > 0 ? "current" : "upcoming",
        },
        {
          number: 3,
          title: "Edit, approve, or reject with reasons",
          detail: "Review each candidate before the target window opens. Click Expire Overdue to close unreviewed claims after deadline.",
          status: d3Approved > 0 || d3Resolved > 0 ? "done" : d3Total > 0 ? "current" : "upcoming",
        },
        {
          number: 4,
          title: "Resolve & inspect 8-week trial report",
          detail: "Internal snapshot claims auto-resolve from the target D0 snapshot; review baseline comparisons in the Reports tab.",
          status: d3Resolved > 0 ? "done" : d3Approved > 0 ? "current" : "upcoming",
          actionLabel: d3Resolved > 0 ? "Open Reports" : undefined,
          actionTab: "reports",
        },
      ],
    };
  }

  if (tab === "D4") {
    return {
      id: "D4",
      title: "How constrained trend fitting works",
      purpose:
        "Checks whether observed signal activity is actually moving using only comparable complete weekly snapshots (matching panel, classifier, and dedup versions). Always warns that signal counts measure reporting activity, not real-world AI capability.",
      outputs: "data/dvl/trends-latest.json (SHA-256 verified)",
      steps: [
        {
          number: 1,
          title: `Collect ${minWeeks}+ comparable complete weeks`,
          detail: `You currently have ${completeSnaps} complete snapshot(s). Advanced acceleration and changepoint tests unlock at ${st?.d4.min_advanced_weeks ?? 16}+ comparable weeks.`,
          status: completeSnaps >= minWeeks ? "done" : "current",
          actionLabel: completeSnaps < minWeeks ? "Go to D0" : undefined,
          actionTab: "D0",
        },
        {
          number: 2,
          title: "Run Analyze for a metric",
          detail: 'Choose "eligible_event_count" or "category:<name>" (for example category:safety) and click Analyze. With <12 weeks the report honestly saves status=insufficient_data.',
          status: d4HasReport ? "done" : "current",
        },
        {
          number: 3,
          title: "Verify SHA-256 integrity & leave-one-source-out sensitivity",
          detail: "Click Verify Hash to confirm trends-latest.json was not tampered with, and inspect whether any single feed drives the slope.",
          status: d4Ok ? "done" : d4HasReport ? "current" : "upcoming",
        },
      ],
    };
  }

  if (tab === "D5") {
    return {
      id: "D5",
      title: "How gated trend_based scenarios work",
      purpose:
        "Translates a validated D4 trend report into 4 deterministic scenario variants (continuation, acceleration, saturation, reversal) using versioned mapping rules. Six core capability parameters are hard-protected from publication-frequency edits.",
      outputs: "data/dvl/trend-scenarios-latest.json",
      steps: [
        {
          number: 1,
          title: "Satisfy D4 trend gate (12+ comparable weeks)",
          detail: d4Ok ? "D4 trend report is status=ok." : "Requires trends-latest.json with status=ok, unless running explicit unvalidated what-if mode.",
          status: d4Ok ? "done" : "blocked",
          actionLabel: !d4Ok ? "Go to D4" : undefined,
          actionTab: "D4",
        },
        {
          number: 2,
          title: "Pass human direction benchmark gate",
          detail: benchValid
            ? "Human benchmark validated (>=2 reviewers, kappa >=0.70, accuracy >=0.80, zero leakage)."
            : "Record an independent paired-reviewer benchmark result in Open Gates before generating validated scenarios.",
          status: benchValid ? "done" : "blocked",
          actionLabel: !benchValid ? "Open Gates" : undefined,
          actionTab: "gates",
        },
        {
          number: 3,
          title: "Generate 4 scenario variants & inspect deltas",
          detail: "Select a baseline preset, seed, and ontology version, then click Generate 4 Variants. Empirical coverage ratio remains 0 by design.",
          status: d5FamilyCount > 0 ? "done" : d4Ok && benchValid ? "current" : "upcoming",
        },
      ],
    };
  }

  if (tab === "gates") {
    return {
      id: "gates",
      title: "How to clear open validation gates",
      purpose:
        "Tracks every empirical prerequisite that must be satisfied before automated outputs may be promoted as validated evidence. No placeholder metrics are allowed.",
      outputs: "data/dvl/direction_benchmark_summary.json",
      steps: [
        {
          number: 1,
          title: "Inspect each gate status below",
          detail: 'Gates move from "gated" or "pending" to "ready" automatically as snapshots, resolved forecasts, smoke checks, and benchmark records are completed.',
          status: "current",
        },
        {
          number: 2,
          title: "Record external human benchmark only when measured",
          detail: "Requires >=2 independent paired reviewers, Cohen's kappa >=0.70, overall accuracy >=0.80, and zero train/test split leakage.",
          status: benchValid ? "done" : "upcoming",
        },
      ],
    };
  }

  // Default: wizard overview
  return {
    id: "wizard",
    title: "Recommended end-to-end DVL runbook",
    purpose:
      "Follow this ordered sequence to run the full Data Validation Loop safely — from immutable weekly data capture through numerical forecasts, local topic discovery, human-reviewed hypotheses, constrained trend analysis, and gated scenario generation.",
    outputs: "Hash-chained ledgers & JSON reports under data/dvl/",
    steps: [
      {
        number: 1,
        title: "Freeze weekly data (D0)",
        detail: `${completeSnaps} complete / ${totalSnaps} total snapshot(s). Start by freezing the current ISO week.`,
        status: completeSnaps > 0 ? "done" : "current",
        actionLabel: "Open D0",
        actionTab: "D0",
      },
      {
        number: 2,
        title: "Pre-register & score numerical forecasts (D1)",
        detail: `${d1Total} registered · ${d1Resolved}/${minCal} resolved toward calibration threshold.`,
        status: d1Resolved >= minCal ? "done" : d1Total > 0 ? "current" : completeSnaps > 0 ? "current" : "upcoming",
        actionLabel: "Open D1",
        actionTab: "D1",
      },
      {
        number: 3,
        title: "Verify Ollama bge-m3 & propose weak-signal topics (D2)",
        detail: smokePass
          ? `Smoke check passed · ${d2Approved} approved topic(s).`
          : ollamaReachable
            ? `Ollama reachable, ${modelReady ? `run smoke check for ${ctx.d2Model}` : `pull ${ctx.d2Model} first`}.`
            : "Start local Ollama with bge-m3 to unlock topic discovery.",
        status: d2Approved > 0 ? "done" : smokePass ? "current" : "blocked",
        command: modelReady ? `npx tsx scripts/verify-embeddings.ts --model ${ctx.d2Model}` : `ollama pull ${ctx.d2Model}`,
        actionLabel: "Open D2",
        actionTab: "D2",
      },
      {
        number: 4,
        title: "Generate, review & resolve hypotheses (D3)",
        detail: `${d3Total} in ledger · ${d3Approved} approved · ${d3Resolved} resolved.`,
        status: d3Resolved > 0 ? "done" : d3Total > 0 ? "current" : completeSnaps > 0 ? "current" : "upcoming",
        actionLabel: "Open D3",
        actionTab: "D3",
      },
      {
        number: 5,
        title: "Run constrained trend analysis (D4)",
        detail: `${completeSnaps}/${minWeeks} comparable complete weeks collected.`,
        status: d4Ok ? "done" : d4HasReport ? "current" : "upcoming",
        actionLabel: "Open D4",
        actionTab: "D4",
      },
      {
        number: 6,
        title: "Unlock gates & generate trend_based scenarios (D5)",
        detail: `${benchValid ? "Benchmark validated" : "Benchmark pending"} · ${d5FamilyCount} variant(s) stored.`,
        status: d5FamilyCount > 0 && benchValid ? "done" : d4Ok && benchValid ? "current" : "blocked",
        actionLabel: "Open D5",
        actionTab: "D5",
      },
    ],
  };
}
