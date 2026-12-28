import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  HelpCircle,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";
import type {
  CollisionPair,
  DiagnosticGateAssessment,
  ExperimentSummary,
  ScenarioItem,
  SignalItem,
  SourceGovernanceOverride,
  ValidationRecord,
} from "../types";
import {
  buildScenarioDiagnostics,
  formatPairPolicy,
  getGateReasonGuide,
  scenarioDeepLink,
  type ScenarioDiagnosticRow,
  type ScenarioGateRole,
} from "../utils/gateDiagnostics";
import { go, routeHref } from "../utils/workflow";

const pct = (x: number) => Number((x * 100).toFixed(1)) + "%";

function section(sc: ScenarioItem | undefined, path: string): string {
  const v = path
    .split(".")
    .reduce<unknown>(
      (obj, k) => (obj && typeof obj === "object" ? (obj as Record<string, unknown>)[k] : undefined),
      sc?.assembled_data.scenario,
    );
  return Array.isArray(v) ? v.join(" • ") : String(v ?? "Section unavailable");
}

function highlight(text: string, other: string) {
  const words = new Set(
    other
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3),
  );
  return text.split(/(\s+)/).map((w, i) =>
    words.has(w.toLowerCase().replace(/[^a-z0-9]/g, "")) ? (
      <mark key={i} className="rounded bg-amber-200/80 px-0.5 text-slate-950">
        {w}
      </mark>
    ) : (
      w
    ),
  );
}

function shortModel(model: string): string {
  return model === "oasios-deterministic-template-v2" ? "deterministic-v2" : model;
}

const ROLE_STYLES: Record<ScenarioGateRole, { badge: string; label: string; rowBg: string }> = {
  blocking: {
    badge: "border-rose-300 bg-rose-100 text-rose-900",
    label: "BLOCKING",
    rowBg: "bg-rose-50/40",
  },
  flagged: {
    badge: "border-amber-300 bg-amber-100 text-amber-900",
    label: "FLAGGED",
    rowBg: "bg-amber-50/30",
  },
  info: {
    badge: "border-teal-200 bg-teal-50 text-teal-900",
    label: "INFO",
    rowBg: "bg-white",
  },
  clear: {
    badge: "border-emerald-200 bg-emerald-50 text-emerald-800",
    label: "CLEAR",
    rowBg: "bg-white",
  },
};

type PairFilterMode = "all" | "duplicates" | "hard_gate" | "inherited" | "template_overlap";
type ScenarioFilterMode = "all" | "blocking" | "flagged" | "issues" | "clear";

export function GatePanel({
  experiments,
  scenarios,
  report,
  signals,
  validationRecords,
  sourceGovernanceOverrides,
  id,
  onGateSaved,
}: {
  experiments: ExperimentSummary[];
  scenarios: ScenarioItem[];
  signals: SignalItem[];
  validationRecords: ValidationRecord[];
  sourceGovernanceOverrides: SourceGovernanceOverride[];
  report?: DiagnosticGateAssessment;
  id: string | null;
  onGateSaved?: (experimentId: string, gate: DiagnosticGateAssessment) => void;
}) {
  const [preview, setPreview] = useState<DiagnosticGateAssessment | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [error, setError] = useState("");
  const [showGuide, setShowGuide] = useState(true);
  const [scenarioFilter, setScenarioFilter] = useState<ScenarioFilterMode>("all");
  const [expandedScenarioIds, setExpandedScenarioIds] = useState<Record<string, boolean>>({});
  const [pairFilterMode, setPairFilterMode] = useState<PairFilterMode>("all");
  const [pair, select] = useState<CollisionPair | null>(null);
  const [sort, setSort] = useState({ key: "Similarity", dir: -1 });
  const [filter, setFilter] = useState("");

  const historical = id ? experiments.find((e) => e.id === id)?.diagnostic_gate : report;
  const gate = preview ?? historical;
  const selectedExp = id ? experiments.find((e) => e.id === id) ?? null : null;

  const scopedScenarios = useMemo(
    () => (id ? scenarios.filter((s) => s.experiment_id === id) : scenarios),
    [id, scenarios],
  );

  const scenarioDiagnostics = useMemo(
    () =>
      buildScenarioDiagnostics({
        scenarios: scopedScenarios,
        validationRecords,
        gate,
      }),
    [scopedScenarios, validationRecords, gate],
  );

  const blockingCount = scenarioDiagnostics.filter((r) => r.role === "blocking").length;
  const flaggedCount = scenarioDiagnostics.filter((r) => r.role === "flagged").length;
  const clearCount = scenarioDiagnostics.filter((r) => r.role === "clear").length;
  const issueCount = scenarioDiagnostics.filter(
    (r) =>
      r.role === "blocking" ||
      r.role === "flagged" ||
      r.semanticWarnings.length > 0 ||
      r.errors.length > 0,
  ).length;

  const filteredScenarios = useMemo(() => {
    switch (scenarioFilter) {
      case "blocking":
        return scenarioDiagnostics.filter((r) => r.role === "blocking");
      case "flagged":
        return scenarioDiagnostics.filter((r) => r.role === "flagged");
      case "issues":
        return scenarioDiagnostics.filter(
          (r) =>
            r.role === "blocking" ||
            r.role === "flagged" ||
            r.semanticWarnings.length > 0 ||
            r.errors.length > 0,
        );
      case "clear":
        return scenarioDiagnostics.filter((r) => r.role === "clear" || r.role === "info");
      default:
        return scenarioDiagnostics;
    }
  }, [scenarioDiagnostics, scenarioFilter]);

  const allSemanticWarnings = useMemo(() => {
    const items: Array<{ row: ScenarioDiagnosticRow; issue: ScenarioDiagnosticRow["semanticWarnings"][number] }> = [];
    for (const row of scenarioDiagnostics) {
      for (const issue of row.semanticWarnings) {
        items.push({ row, issue });
      }
    }
    return items;
  }, [scenarioDiagnostics]);

  async function reassess(save = false) {
    if (!id) return;
    if (save) setSaving(true);
    else setBusy(true);
    setError("");
    setSaveMessage("");
    try {
      const batch = scenarios.filter((s) => s.experiment_id === id);
      const ids = new Set(batch.map((s) => s.id));
      const response = await fetch("/api/pipeline/reassess-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          experimentId: id,
          scenarios: batch,
          signals,
          validationRecords: validationRecords.filter((r) => ids.has(r.scenario_id)),
          sourceGovernanceOverrides,
          save,
          previousGate: save ? (historical ?? null) : undefined,
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error || "Unable to reassess. Check that the experiment has scenarios.");
      }
      const nextGate = (await response.json()) as DiagnosticGateAssessment;
      if (save) {
        setPreview(null);
        setSaveMessage(
          `Saved new verdict (${nextGate.publication_state.toUpperCase()}, ${nextGate.rule_version ?? "gate-rules-v2"}). Previous verdict preserved in history.`,
        );
        onGateSaved?.(id, nextGate);
      } else {
        setPreview(nextGate);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reassessment unavailable.");
    } finally {
      setBusy(false);
      setSaving(false);
    }
  }

  function toggleScenario(scId: string) {
    setExpandedScenarioIds((prev) => ({ ...prev, [scId]: !prev[scId] }));
  }

  function isExpanded(row: ScenarioDiagnosticRow): boolean {
    if (row.scenarioId in expandedScenarioIds) return Boolean(expandedScenarioIds[row.scenarioId]);
    // Auto-expand blocking scenarios so the user immediately sees why they block
    return row.role === "blocking" && (row.semanticWarnings.length > 0 || row.errors.length > 0);
  }

  const m = gate?.metrics;
  const allPairs = useMemo(() => gate?.colliding_pairs ?? [], [gate]);

  const pairCounts = useMemo(() => {
    let duplicates = 0;
    let hardGate = 0;
    let inherited = 0;
    let templateOverlap = 0;
    for (const p of allPairs) {
      if (p.exact_duplicate || p.near_duplicate) duplicates++;
      else if (p.template_overlap) templateOverlap++;
      else if (p.contributes_to_hard_gate) hardGate++;
      else inherited++;
    }
    return { duplicates, hardGate, inherited, templateOverlap };
  }, [allPairs]);

  function cells(p: CollisionPair) {
    return {
      "Scenario A": p.scenario_a_title || p.scenario_a_id,
      "Scenario B": p.scenario_b_title || p.scenario_b_id,
      Relationship: p.relationship,
      Sections: [
        ...p.matched_sections.map((s) => s.path.replace(/[_.]/g, " ")),
        ...(p.wildcard_collided ? ["wildcards"] : []),
      ].join(", "),
      Similarity: p.max_similarity,
      Policy: formatPairPolicy(p).label,
    };
  }

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return allPairs
      .filter((p) => {
        if (pairFilterMode === "duplicates" && !(p.exact_duplicate || p.near_duplicate)) return false;
        if (
          pairFilterMode === "hard_gate" &&
          (p.exact_duplicate || p.near_duplicate || p.template_overlap || !p.contributes_to_hard_gate)
        )
          return false;
        if (pairFilterMode === "template_overlap" && !p.template_overlap) return false;
        if (
          pairFilterMode === "inherited" &&
          (p.exact_duplicate || p.near_duplicate || p.template_overlap || p.contributes_to_hard_gate)
        )
          return false;
        if (!q) return true;
        return JSON.stringify(p).toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const k = sort.key as keyof ReturnType<typeof cells>;
        return (
          sort.dir *
          (k === "Similarity"
            ? a.max_similarity - b.max_similarity
            : String(cells(a)[k]).localeCompare(String(cells(b)[k])))
        );
      });
  }, [allPairs, pairFilterMode, filter, sort]);

  const state = gate?.publication_state ?? null;
  const dupCount = gate?.blocking_reasons.find((r) => r.code === "DUPLICATE_NARRATIVE")?.observed ?? 0;
  const missingStoredPairs = Boolean(id && gate && !gate.colliding_pairs);
  const nEffValue = m ? (m.evidence_n_eff ?? m.batch_n_eff) : null;
  const nEffApplicable = Boolean(
    m && ((m.evidence_scenarios >= 3) || (gate?.scope === "batch" && m.total_scenarios >= 3)),
  );

  return (
    <section className="space-y-5 text-sm text-slate-800">
      {/* Header & scope controls */}
      <div className="obs-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-[#102a43]">Gate &amp; Collisions</h2>
            <p className="max-w-2xl text-xs text-slate-600">
              Diagnose exactly which scenarios, semantic warnings, or overlapping pairs block or flag an
              experiment—and follow the recommended step to fix and rerun.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="obs-secondary !min-h-[34px] !px-3 !py-1.5 !text-xs"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              {showGuide ? "Hide instructions" : "How this works"}
            </button>
            <a
              className="obs-secondary !min-h-[34px] !px-3 !py-1.5 !text-xs"
              href={routeHref("experiments")}
            >
              Experiments
            </a>
            {id && (
              <a
                className="obs-secondary !min-h-[34px] !px-3 !py-1.5 !text-xs"
                href={routeHref("scenarios", new URLSearchParams({ experiment: id }).toString())}
              >
                Inspect batch scenarios
              </a>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
          <div className="min-w-[260px] flex-1">
            <label
              htmlFor="gate-scope-select"
              className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
            >
              Assessment scope
            </label>
            <select
              id="gate-scope-select"
              aria-label="Assessment scope"
              className="w-full max-w-xl rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
              value={id ?? ""}
              onChange={(e) => {
                setPreview(null);
                setError("");
                setScenarioFilter("all");
                setPairFilterMode("all");
                go(
                  "gate-collisions",
                  e.target.value ? "experiment=" + encodeURIComponent(e.target.value) : "",
                );
              }}
            >
              <option value="">
                Pooled report (all non-controlled experiments)
                {report ? ` — [${report.publication_state.toUpperCase()}]` : ""}
              </option>
              {experiments.map((e) => {
                const st = e.diagnostic_gate?.publication_state;
                const tag = st ? ` [${st.toUpperCase()}]` : "";
                return (
                  <option key={e.id} value={e.id}>
                    {e.name}
                    {tag}
                  </option>
                );
              })}
            </select>
          </div>

          {id && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={missingStoredPairs && !preview ? "obs-primary !min-h-[36px] !px-3.5 !text-xs" : "obs-secondary !min-h-[36px] !px-3.5 !text-xs"}
                disabled={busy}
                onClick={() => (preview ? setPreview(null) : void reassess())}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                {busy
                  ? "Checking batch…"
                  : preview
                    ? "Return to saved snapshot"
                    : "Reassess current batch"}
              </button>
            </div>
          )}
        </div>

        {preview && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-900">
            <div>
              <strong>Live preview active:</strong> Showing freshly computed pairs and semantic details for
              the current scenarios. Original saved gate status was{" "}
              <strong className="uppercase">{historical?.publication_state ?? "unavailable"}</strong>. Saved
              records are unchanged until you save.
            </div>
            {id && (
              <button
                type="button"
                disabled={saving || busy}
                onClick={() => void reassess(true)}
                className="obs-primary !min-h-[32px] shrink-0 !px-3 !py-1 !text-xs"
              >
                {saving ? "Saving…" : "Save new verdict"}
              </button>
            )}
          </div>
        )}
        {saveMessage && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            {saveMessage}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            {error}
          </div>
        )}
      </div>

      {/* Instructions */}
      {showGuide && (
        <div className="obs-card border-teal-200 bg-teal-50/40 p-5 text-xs text-slate-700">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#102a43]">
              How to read the publication gate &amp; fix a blocked experiment
            </h3>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="rounded p-1 text-slate-500 hover:bg-white hover:text-slate-800"
              aria-label="Hide instructions"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1">
              <div className="font-semibold text-[#102a43]">1. Understand the status</div>
              <p>
                <strong className="text-rose-800">BLOCKED</strong> means at least one hard rule failed
                (semantic warnings on validated scenarios, exact/near duplicate text, high boilerplate,
                signal dominance, or collapsed diversity).{" "}
                <strong className="text-amber-800">FLAGGED</strong> means soft warnings or small sample size
                (&lt;3 scenarios). <strong className="text-emerald-800">CLEARED</strong> means all checks
                passed.
              </p>
            </div>
            <div className="space-y-1">
              <div className="font-semibold text-[#102a43]">2. Find the exact culprit</div>
              <p>
                Use the <strong>Scenarios in this batch</strong> table below—blocking scenarios appear first
                with badges and expandable semantic warnings. Click any row in{" "}
                <strong>Colliding &amp; overlapping pairs</strong> to read both texts side by side.
              </p>
            </div>
            <div className="space-y-1">
              <div className="font-semibold text-[#102a43]">3. Fix &amp; rerun cleanly</div>
              <p>
                Click <strong>Open scenario</strong> to inspect its full text and validation log. Delete or
                archive duplicate/glitched runs, click <strong>Re-sample</strong> for concentrated
                evidence batches, or rerun with a new seed (or Ollama for richer prose). Then click{" "}
                <strong>Reassess current batch</strong> to preview the updated gate.
              </p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-teal-200/70 pt-2.5 text-[11px] text-slate-600">
            <span>
              <strong>Non-entity semantic rate:</strong> advisory &gt;{" "}
              {(gate?.thresholds.semantic_warnings_per_scenario_advisory_threshold ?? 0).toFixed(2)}/sc,
              blocks &gt;{" "}
              {(gate?.thresholds.semantic_warnings_per_scenario_block_threshold ?? 0.1).toFixed(2)}/sc
              (entity warnings shown separately, never block)
            </span>
            <span>
              <strong>Duplicates:</strong> max 0 pairs &ge; 98% similar
            </span>
            <span>
              <strong>Unrelated boilerplate:</strong> max {gate?.thresholds.max_boilerplate_rate_pct ?? 10}%
            </span>
            <span>
              <strong>Top-1 signal capture:</strong> max {gate?.thresholds.top1_provenance_capture_max_pct ?? 35}%
            </span>
            <span>
              <strong>Diversity (n_eff):</strong> min {gate?.thresholds.evidence_min_n_eff ?? 3.0} (for batches of 3+)
            </span>
          </div>
        </div>
      )}

      {/* Missing stored pairs prompt for historical saved experiments */}
      {missingStoredPairs && !preview && (
        <div className="obs-card flex flex-wrap items-center justify-between gap-3 border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <div>
            <strong>Pair details were not saved with this historical experiment snapshot.</strong> Scenario
            semantic warnings below are shown live from validation records, and you can compute live pair
            matches without changing saved data.
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void reassess()}
            className="obs-primary !min-h-[34px] !px-3 !py-1.5 !text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
            Compute live pairs &amp; reassessment
          </button>
        </div>
      )}

      {!gate || !m ? (
        <div className="obs-card p-6 text-center text-xs text-slate-600">
          No gate assessment is available for this selection yet.
          {id && scopedScenarios.length > 0 && (
            <div className="mt-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void reassess()}
                className="obs-primary !min-h-[36px] !text-xs"
              >
                Run live batch assessment
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Status banner & KPI cards */}
          <div className="obs-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {state === "blocked" ? (
                  <ShieldAlert className="h-6 w-6 text-rose-600" />
                ) : state === "flagged" ? (
                  <AlertTriangle className="h-6 w-6 text-amber-600" />
                ) : (
                  <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                )}
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] font-bold tracking-wide ${
                        state === "blocked"
                          ? "border-rose-300 bg-rose-100 text-rose-900"
                          : state === "flagged"
                            ? "border-amber-300 bg-amber-100 text-amber-900"
                            : "border-emerald-300 bg-emerald-50 text-emerald-800"
                      }`}
                    >
                      {state?.toUpperCase()}
                    </span>
                    <span className="text-sm font-semibold text-[#102a43]">
                      {selectedExp ? selectedExp.name : "Pooled Observatory Report"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {m.total_scenarios} scenarios ({m.validated_scenarios} validated, {m.rejected_scenarios} rejected) ·{" "}
                    {gate.similarity_algorithm_version ?? "Legacy assessment"} · Evaluated{" "}
                    {new Date(gate.evaluated_at).toLocaleString()}
                  </p>
                </div>
              </div>
              {selectedExp && (
                <div className="text-right font-mono text-[11px] text-slate-500">
                  <div>{selectedExp.generation_method}</div>
                  {selectedExp.random_seed !== null && <div>seed {selectedExp.random_seed}</div>}
                </div>
              )}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <MetricCard
                label="Semantic warning rate"
                value={
                  m.semantic_warnings_per_scenario != null
                    ? `${m.semantic_warnings_per_scenario.toFixed(2)} / sc`
                    : `${m.semantic_warnings_on_validated}`
                }
                limit={
                  m.semantic_warnings_per_scenario != null
                    ? `blocks > ${(gate.thresholds.semantic_warnings_per_scenario_block_threshold ?? 0.1).toFixed(2)}/sc · ${m.semantic_warnings_on_validated} non-entity` +
                      ((m.entity_warnings_on_validated ?? 0) > 0
                        ? ` · ${m.entity_warnings_on_validated} entity info`
                        : "")
                    : `blocks > ${gate.thresholds.semantic_warnings_block_threshold ?? 12} (adv > ${gate.thresholds.max_semantic_warnings_validated})`
                }
                status={
                  gate.blocking_reasons.some(
                    (r) => r.code === "SEMANTIC_WARNINGS_ON_VALIDATED_EXCEEDED",
                  )
                    ? "bad"
                    : gate.flag_reasons.some(
                          (r) => r.code === "SEMANTIC_WARNINGS_ON_VALIDATED_ADVISORY",
                        )
                      ? "warn"
                      : "ok"
                }
              />
              <MetricCard
                label="Duplicate pairs (≥98%)"
                value={`${dupCount}`}
                limit="limit 0"
                status={dupCount > 0 ? "bad" : "ok"}
              />
              <MetricCard
                label="Unrelated boilerplate"
                value={
                  m.unrelated_boilerplate_rate_pct == null
                    ? "n/a"
                    : `${m.unrelated_boilerplate_rate_pct}%`
                }
                limit={`limit ${gate.thresholds.max_boilerplate_rate_pct}%`}
                status={
                  m.unrelated_boilerplate_rate_pct != null &&
                  m.unrelated_boilerplate_rate_pct > gate.thresholds.max_boilerplate_rate_pct
                    ? "bad"
                    : "ok"
                }
              />
              <MetricCard
                label="Top-1 signal capture"
                value={`${m.top1_provenance_capture_pct}%`}
                limit={`limit ${gate.thresholds.top1_provenance_capture_max_pct}%`}
                status={
                  gate.blocking_reasons.some((r) => r.code === "TOP1_PROVENANCE_CAPTURE_EXCEEDED")
                    ? "bad"
                    : "ok"
                }
              />
              <MetricCard
                label="Effective diversity (n_eff)"
                value={nEffValue !== null ? nEffValue.toFixed(1) : "—"}
                limit={
                  nEffApplicable
                    ? `min ${gate.thresholds.evidence_min_n_eff.toFixed(1)}`
                    : "applies at 3+ runs"
                }
                status={
                  gate.blocking_reasons.some(
                    (r) =>
                      r.code === "EVIDENCE_COHORT_LOW_N_EFF" || r.code === "BATCH_COHORT_LOW_N_EFF",
                  )
                    ? "bad"
                    : gate.flag_reasons.some(
                          (r) =>
                            r.code === "EVIDENCE_LOW_SAMPLE_COUNT" ||
                            r.code === "EVIDENCE_COHORT_ADVISORY_N_EFF",
                        )
                      ? "warn"
                      : "ok"
                }
              />
            </div>

            {m.template_overlap_rate_pct != null && m.template_overlap_rate_pct > 0 && (
              <p className="mt-3 text-[11px] text-slate-600">
                Informational: <strong>{m.template_overlap_scenarios ?? 0}</strong> scenarios (
                {m.template_overlap_rate_pct}%) share expected cross-experiment deterministic template
                phrasing with distinct parameters. This does <strong>not</strong> block the gate.
                {m.lineage_boilerplate_rate_pct != null && m.lineage_boilerplate_rate_pct > 0
                  ? ` Lineage overlap: ${m.lineage_boilerplate_rate_pct}%.`
                  : ""}
              </p>
            )}
            {gate.lineage_warning && (
              <p className="mt-1 text-[11px] text-slate-600">{gate.lineage_warning}</p>
            )}
            {gate.verdict_history && gate.verdict_history.length > 0 && (
              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700">
                <div className="mb-1.5 font-semibold text-[#102a43]">
                  Previous saved verdicts ({gate.verdict_history.length})
                </div>
                <ul className="space-y-1 font-mono text-[10.5px]">
                  {[...gate.verdict_history].reverse().map((h, idx) => (
                    <li key={`${h.evaluated_at}-${idx}`} className="flex flex-wrap items-center gap-x-2">
                      <span className="font-bold uppercase text-slate-900">{h.publication_state}</span>
                      <span>· {new Date(h.evaluated_at).toLocaleString()}</span>
                      <span>· rules: {h.rule_version}</span>
                      {h.semantic_warnings_per_scenario != null
                        ? <span>· rate: {h.semantic_warnings_per_scenario.toFixed(2)}/sc</span>
                        : h.semantic_warnings_on_validated != null
                          ? <span>· sem warn: {h.semantic_warnings_on_validated}</span>
                          : null}
                      {h.entity_warnings_on_validated != null && h.entity_warnings_on_validated > 0 && (
                        <span>· entity info: {h.entity_warnings_on_validated}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Actionable reasons list */}
          {(gate.blocking_reasons.length > 0 || gate.flag_reasons.length > 0) && (
            <div className="obs-card space-y-3 p-5">
              <h3 className="text-sm font-bold text-[#102a43]">
                {gate.blocking_reasons.length > 0
                  ? "What is blocking this assessment & how to fix it"
                  : "Advisory flags & recommended improvements"}
              </h3>
              <div className="grid gap-3 md:grid-cols-2">
                {gate.blocking_reasons.map((r, i) => {
                  const guide = getGateReasonGuide(r);
                  return (
                    <div
                      key={`b-${i}`}
                      className="rounded-lg border border-rose-200 bg-rose-50/60 p-3.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-bold text-rose-950">{guide.title}</div>
                        <span className="shrink-0 rounded bg-rose-200/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-900">
                          BLOCKING
                        </span>
                      </div>
                      <p className="mt-1 text-[11.5px] font-medium text-rose-900">{r.message}</p>
                      <p className="mt-1 text-[11px] text-slate-700">{guide.whyItMatters}</p>
                      <ol className="mt-2 list-decimal space-y-0.5 pl-4 text-[11px] text-slate-800">
                        {guide.steps.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ol>
                    </div>
                  );
                })}
                {gate.flag_reasons.map((r, i) => {
                  const guide = getGateReasonGuide(r);
                  return (
                    <div
                      key={`f-${i}`}
                      className="rounded-lg border border-amber-200 bg-amber-50/60 p-3.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-bold text-amber-950">{guide.title}</div>
                        <span className="shrink-0 rounded bg-amber-200/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                          FLAG
                        </span>
                      </div>
                      <p className="mt-1 text-[11.5px] font-medium text-amber-900">{r.message}</p>
                      <p className="mt-1 text-[11px] text-slate-700">{guide.whyItMatters}</p>
                      <ol className="mt-2 list-decimal space-y-0.5 pl-4 text-[11px] text-slate-800">
                        {guide.steps.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ol>
                    </div>
                  );
                })}
              </div>
              {gate.recovery_hint && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11.5px] text-slate-700">
                  <strong>Quick summary:</strong> {gate.recovery_hint}
                </div>
              )}
            </div>
          )}

          {/* Per-scenario breakdown (culprits sorted first!) */}
          <div className="obs-card space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#102a43]">
                  Scenarios in this {id ? "experiment" : "report"} — culprit breakdown
                </h3>
                <p className="text-[11px] text-slate-600">
                  Blocking scenarios are sorted to the top. Click any scenario row to expand exact
                  semantic warnings, field paths, and fix tips.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {(
                  [
                    ["all", `All (${scenarioDiagnostics.length})`],
                    ["blocking", `Blocking (${blockingCount})`],
                    ["flagged", `Flagged (${flaggedCount})`],
                    ["issues", `Any issue (${issueCount})`],
                    ["clear", `Clear/Info (${clearCount})`],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setScenarioFilter(mode)}
                    className={`rounded-md border px-2.5 py-1 font-medium transition-colors ${
                      scenarioFilter === mode
                        ? "border-teal-700 bg-teal-700 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredScenarios.length === 0 ? (
              <p className="rounded-lg bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                No scenarios match this filter.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200">
                {filteredScenarios.map((row) => {
                  const style = ROLE_STYLES[row.role];
                  const expanded = isExpanded(row);
                  const hasDetails =
                    row.semanticWarnings.length > 0 ||
                    row.otherWarnings.length > 0 ||
                    row.errors.length > 0 ||
                    row.duplicatePairs.length > 0 ||
                    row.hardGatePairs.length > 0 ||
                    row.inheritedPairs.length > 0 ||
                    row.templateOverlapPairs.length > 0 ||
                    row.usesTop1Signal;

                  return (
                    <div key={row.scenarioId} className={style.rowBg}>
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                        <div className="flex min-w-0 flex-1 items-start gap-2">
                          <button
                            type="button"
                            onClick={() => toggleScenario(row.scenarioId)}
                            className="mt-0.5 shrink-0 rounded p-0.5 text-slate-500 hover:bg-slate-200/70"
                            aria-expanded={expanded}
                            aria-label={`${expanded ? "Collapse" : "Expand"} details for ${row.title}`}
                          >
                            {expanded ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </button>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${style.badge}`}
                              >
                                {style.label}
                              </span>
                              <button
                                type="button"
                                onClick={() => toggleScenario(row.scenarioId)}
                                className="truncate text-left text-xs font-semibold text-[#102a43] hover:text-teal-800"
                              >
                                {row.title}
                              </button>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-500">
                              <span>{row.generationMethod}</span>
                              <span>· {shortModel(row.modelName)}</span>
                              <span>· status: {row.status}</span>
                              {row.badges.map((b, idx) => (
                                <span
                                  key={idx}
                                  className={`rounded px-1.5 py-0.5 font-sans text-[10px] font-medium ${
                                    b.includes("duplicate") ||
                                    b.includes("semantic") ||
                                    b.includes("boilerplate") ||
                                    b.includes("top-1")
                                      ? "bg-rose-100 text-rose-800"
                                      : b.includes("Rejected") || b.includes("other warning")
                                        ? "bg-amber-100 text-amber-900"
                                        : "bg-slate-100 text-slate-700"
                                  }`}
                                >
                                  {b}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>

                        <a
                          href={row.href}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-teal-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-50"
                        >
                          Open scenario
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>

                      {expanded && (
                        <div className="space-y-3 border-t border-slate-200/80 bg-white px-4 py-3 text-xs">
                          {!hasDetails ? (
                            <p className="text-[11px] text-emerald-700">
                              No warnings, validation errors, or pair collisions recorded for this
                              scenario.
                            </p>
                          ) : (
                            <>
                              {row.semanticWarnings.length > 0 && (
                                <div className="space-y-2">
                                  <div className="text-[11px] font-bold uppercase tracking-wide text-rose-800">
                                    Semantic warnings on validated scenario ({row.semanticWarnings.length})
                                  </div>
                                  {row.semanticWarnings.map((w, idx) => (
                                    <div
                                      key={idx}
                                      className="rounded-lg border border-rose-200 bg-rose-50/50 p-3"
                                    >
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-semibold text-rose-950">
                                          {w.guidance.label}
                                        </span>
                                        <code className="rounded bg-white px-1.5 py-0.5 text-[10px] text-rose-800 ring-1 ring-rose-200">
                                          {w.code}
                                        </code>
                                        {w.path && (
                                          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700">
                                            field: {w.path}
                                          </code>
                                        )}
                                      </div>
                                      <p className="mt-1 text-[11.5px] text-slate-800">{w.message}</p>
                                      <p className="mt-1.5 text-[11px] text-slate-700">
                                        <strong>What this means:</strong> {w.guidance.whatItMeans}
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-teal-900">
                                        <strong>How to fix:</strong> {w.guidance.howToFix}
                                      </p>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {row.errors.length > 0 && (
                                <div className="space-y-2">
                                  <div className="text-[11px] font-bold uppercase tracking-wide text-amber-900">
                                    Validation errors ({row.errors.length})
                                  </div>
                                  {row.errors.map((err, idx) => (
                                    <div
                                      key={idx}
                                      className="rounded-lg border border-amber-200 bg-amber-50/50 p-3"
                                    >
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-semibold text-amber-950">
                                          {err.guidance.label}
                                        </span>
                                        <code className="rounded bg-white px-1.5 py-0.5 text-[10px] text-amber-900 ring-1 ring-amber-200">
                                          {err.code}
                                        </code>
                                        <span className="text-[10px] uppercase text-slate-500">
                                          stage: {err.stage}
                                        </span>
                                        {err.path && (
                                          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700">
                                            field: {err.path}
                                          </code>
                                        )}
                                      </div>
                                      <p className="mt-1 text-[11.5px] text-slate-800">{err.message}</p>
                                      <p className="mt-1 text-[11px] text-teal-900">
                                        <strong>How to fix:</strong> {err.guidance.howToFix}
                                      </p>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {row.otherWarnings.length > 0 && (
                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                                    Other validator warnings ({row.otherWarnings.length})
                                  </div>
                                  {row.otherWarnings.map((w, idx) => (
                                    <div
                                      key={idx}
                                      className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px]"
                                    >
                                      <strong>{w.guidance.label}</strong> ({w.stage} ·{" "}
                                      <code>{w.code}</code>
                                      {w.path ? ` · ${w.path}` : ""}): {w.message}
                                    </div>
                                  ))}
                                </div>
                              )}

                              {(row.duplicatePairs.length > 0 ||
                                row.hardGatePairs.length > 0 ||
                                row.inheritedPairs.length > 0 ||
                                row.templateOverlapPairs.length > 0) && (
                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                                    Colliding or overlapping peers
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {[
                                      ...row.duplicatePairs,
                                      ...row.hardGatePairs,
                                      ...row.inheritedPairs,
                                      ...row.templateOverlapPairs,
                                    ].map((p, idx) => {
                                      const otherTitle =
                                        p.scenario_a_id === row.scenarioId
                                          ? p.scenario_b_title || p.scenario_b_id
                                          : p.scenario_a_title || p.scenario_a_id;
                                      const pol = formatPairPolicy(p);
                                      return (
                                        <button
                                          key={idx}
                                          type="button"
                                          onClick={() => select(p)}
                                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-medium hover:opacity-90 ${
                                            pol.tone === "blocking"
                                              ? "border-rose-300 bg-rose-50 text-rose-900"
                                              : pol.tone === "warn"
                                                ? "border-amber-300 bg-amber-50 text-amber-900"
                                                : "border-teal-200 bg-teal-50 text-teal-900"
                                          }`}
                                        >
                                          <span>vs {otherTitle}</span>
                                          <span className="font-mono text-[10px]">
                                            {pct(p.max_similarity)}
                                          </span>
                                          <span className="text-[10px] opacity-80">({pol.label})</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Dedicated summary of all semantic warnings (quick flat view) */}
          {allSemanticWarnings.length > 0 && (
            <div className="obs-card space-y-3 p-5">
              <h3 className="text-sm font-bold text-[#102a43]">
                All semantic warnings ({allSemanticWarnings.length})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                    <tr>
                      <th className="p-2.5">Scenario</th>
                      <th className="p-2.5">Issue</th>
                      <th className="p-2.5">Field</th>
                      <th className="p-2.5">Message &amp; fix</th>
                      <th className="p-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {allSemanticWarnings.map(({ row, issue }, idx) => (
                      <tr key={idx} className="align-top hover:bg-rose-50/30">
                        <td className="p-2.5 font-medium text-[#102a43]">{row.title}</td>
                        <td className="p-2.5">
                          <div className="font-semibold text-rose-900">{issue.guidance.label}</div>
                          <code className="text-[10px] text-slate-500">{issue.code}</code>
                        </td>
                        <td className="p-2.5 font-mono text-[11px] text-slate-600">
                          {issue.path || "—"}
                        </td>
                        <td className="p-2.5 text-[11px] text-slate-700">
                          <div>{issue.message}</div>
                          <div className="mt-1 text-teal-900">
                            <strong>Fix:</strong> {issue.guidance.howToFix}
                          </div>
                        </td>
                        <td className="p-2.5 text-right">
                          <a
                            href={row.href}
                            className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-teal-800 hover:underline"
                          >
                            Open
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Colliding & overlapping scenario pairs */}
          <div className="obs-card space-y-3 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#102a43]">
                  Colliding &amp; overlapping scenario pairs
                </h3>
                <p className="text-[11px] text-slate-600">
                  {gate.colliding_pairs
                    ? `Showing ${rows.length} of ${gate.colliding_pairs_total ?? allPairs.length} matched pairs. Click any row to compare both texts side by side.` +
                      (gate.colliding_pairs_truncated ? " Only the 100 strongest matches are retained." : "")
                    : "Pair details are unavailable in this saved historical snapshot. Click 'Compute live pairs & reassessment' above to inspect them."}
                </p>
              </div>
              {allPairs.length > 0 && (
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {(
                    [
                      ["all", `All (${allPairs.length})`],
                      ["duplicates", `Duplicates (${pairCounts.duplicates})`],
                      ["hard_gate", `Hard-gate (${pairCounts.hardGate})`],
                      ["inherited", `Inherited (${pairCounts.inherited})`],
                      ["template_overlap", `Template info (${pairCounts.templateOverlap})`],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setPairFilterMode(mode)}
                      className={`rounded-md border px-2.5 py-1 font-medium transition-colors ${
                        pairFilterMode === mode
                          ? "border-teal-700 bg-teal-700 text-white"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {allPairs.length > 0 && (
              <input
                className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                placeholder="Search by scenario title, section, or policy…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            )}

            {rows.length === 0 ? (
              <p className="rounded-lg bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                {!gate.colliding_pairs
                  ? "No stored pair data for this snapshot."
                  : allPairs.length === 0
                    ? "No colliding or overlapping scenario pairs were detected."
                    : "No pairs match your current filter."}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                    <tr>
                      {["Scenario A", "Scenario B", "Relationship", "Sections", "Similarity", "Policy"].map(
                        (key) => (
                          <th className="p-2.5" key={key}>
                            <button
                              type="button"
                              className="font-semibold hover:text-[#102a43]"
                              onClick={() => setSort({ key, dir: key === sort.key ? -sort.dir : -1 })}
                            >
                              {key} {key === sort.key ? (sort.dir === 1 ? "↑" : "↓") : ""}
                            </button>
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((p, i) => {
                      const c = cells(p);
                      const pol = formatPairPolicy(p);
                      return (
                        <tr
                          className="cursor-pointer transition-colors hover:bg-teal-50/70"
                          key={`${p.scenario_a_id}-${p.scenario_b_id}-${i}`}
                          onClick={() => select(p)}
                        >
                          <td className="p-2.5">
                            <button
                              type="button"
                              className="text-left font-medium text-teal-800 underline"
                              onClick={(e) => {
                                e.stopPropagation();
                                select(p);
                              }}
                            >
                              {c["Scenario A"]}
                            </button>
                          </td>
                          <td className="p-2.5 font-medium text-slate-800">{c["Scenario B"]}</td>
                          <td className="p-2.5 text-slate-600">
                            {c.Relationship.replaceAll("_", " ")}
                          </td>
                          <td className="p-2.5 text-[11px] text-slate-600">{c.Sections || "—"}</td>
                          <td className="p-2.5 font-mono font-semibold text-slate-900">
                            {pct(c.Similarity)}
                          </td>
                          <td className="p-2.5">
                            <span
                              title={pol.explanation}
                              className={`inline-block whitespace-nowrap rounded border px-2 py-0.5 text-[10.5px] font-semibold ${
                                pol.tone === "blocking"
                                  ? "border-rose-300 bg-rose-100 text-rose-900"
                                  : pol.tone === "warn"
                                    ? "border-amber-300 bg-amber-100 text-amber-900"
                                    : "border-teal-200 bg-teal-50 text-teal-900"
                              }`}
                            >
                              {pol.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Side-by-side comparison modal */}
      {pair && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onClose={() => select(null)}
          onClick={(e) => {
            if (e.target === e.currentTarget) select(null);
          }}
          className="m-auto max-h-[85vh] w-[92vw] max-w-5xl overflow-auto rounded-xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-900/50"
        >
          <div className="sticky top-0 z-10 flex flex-wrap items-start justify-between gap-3 bg-[#102a43] px-6 py-4 text-white">
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-wider text-teal-300">
                Side-by-side pair comparison · {pct(pair.max_similarity)} peak similarity
              </div>
              <h3 className="mt-0.5 text-base font-bold">
                {pair.scenario_a_title || pair.scenario_a_id}{" "}
                <span className="font-normal text-slate-300">vs</span>{" "}
                {pair.scenario_b_title || pair.scenario_b_id}
              </h3>
            </div>
            <button
              type="button"
              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
              onClick={() => select(null)}
            >
              Close
            </button>
          </div>

          <div className="space-y-4 p-6 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div>
                <span className="font-semibold text-[#102a43]">
                  Policy: {formatPairPolicy(pair).label}
                </span>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  {formatPairPolicy(pair).explanation}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={scenarioDeepLink(pair.experiment_a_id, pair.scenario_a_id)}
                  onClick={() => select(null)}
                  className="obs-secondary !min-h-[30px] !px-2.5 !py-1 !text-[11px]"
                >
                  Open Scenario A <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={scenarioDeepLink(pair.experiment_b_id, pair.scenario_b_id)}
                  onClick={() => select(null)}
                  className="obs-secondary !min-h-[30px] !px-2.5 !py-1 !text-[11px]"
                >
                  Open Scenario B <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <p className="text-[11px] text-slate-500">
              Highlighted words appear in both scenarios for that section. Compare whether the overlap is
              true copied prose or expected shared terminology.
            </p>

            {[
              ...pair.matched_sections,
              ...(pair.wildcard_collided
                ? [{ path: "wildcards", similarity: pair.wildcard_similarity }]
                : []),
            ].map((s) => {
              const [a, b] = [pair.scenario_a_id, pair.scenario_b_id].map((k) =>
                section(
                  scenarios.find((sc) => sc.id === k),
                  s.path,
                ),
              );
              return (
                <div key={s.path} className="space-y-2 rounded-lg border border-slate-200 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <b className="text-xs uppercase tracking-wide text-[#102a43]">
                      {s.path.replace(/[_.]/g, " ")}
                    </b>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
                      {pct(s.similarity)} similar
                    </span>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded bg-slate-50 p-3 leading-relaxed">
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        A: {pair.scenario_a_title || pair.scenario_a_id}
                      </div>
                      <p>{highlight(a, b)}</p>
                    </div>
                    <div className="rounded bg-slate-50 p-3 leading-relaxed">
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        B: {pair.scenario_b_title || pair.scenario_b_id}
                      </div>
                      <p>{highlight(b, a)}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </dialog>
      )}
    </section>
  );
}

function MetricCard({
  label,
  value,
  limit,
  status,
}: {
  label: string;
  value: string;
  limit: string;
  status: "ok" | "warn" | "bad";
}) {
  const tone =
    status === "bad"
      ? "border-rose-200 bg-rose-50/70 text-rose-900"
      : status === "warn"
        ? "border-amber-200 bg-amber-50/70 text-amber-900"
        : "border-emerald-200 bg-emerald-50/50 text-emerald-900";
  return (
    <div className={`rounded-lg border p-3 ${tone}`}>
      <div className="text-[10.5px] font-medium opacity-80">{label}</div>
      <div className="mt-1 font-mono text-lg font-bold tabular-nums">{value}</div>
      <div className="text-[10.5px] opacity-75">{limit}</div>
    </div>
  );
}
