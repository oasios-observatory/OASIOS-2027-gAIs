import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  CheckCircle2,
  Dna,
  FileSearch,
  Link2,
  Network,
  ShieldCheck,
} from "lucide-react";
import { MultiAsiTopology } from "./MultiAsiTopology";
import { ScenarioTrajectoryPanel } from "./ScenarioTrajectoryPanel";
import type {
  ScenarioItem,
  ScenarioTrajectory,
  ScenarioUncertaintyQuantification,
  SignalItem,
  ValidationRecord,
} from "../types";

interface ScenarioDetailResponse {
  scenario: ScenarioItem;
  validation_history: ValidationRecord[];
  linked_signals: Array<{
    signal_id: string;
    relationship_description: string;
    signal: SignalItem | null;
  }>;
}

export function ScenariosTab({
  user,
  scenarios,
  signals,
  validationRecords,
  selectedScenarioId,
  experimentFilter,
  onClearExperimentFilter,
  onSelectScenario,
}: {
  user: User | null;
  scenarios: ScenarioItem[];
  signals: SignalItem[];
  validationRecords: ValidationRecord[];
  selectedScenarioId: string | null;
  experimentFilter: string | null;
  onClearExperimentFilter: () => void;
  onSelectScenario: (id: string) => void;
}) {
  const [methodFilter, setMethodFilter] = useState<string>("all");
  const [detail, setDetail] = useState<ScenarioDetailResponse | null>(null);
  const [auditMessage, setAuditMessage] = useState<string | null>(null);
  const [trajectoryFallback, setTrajectoryFallback] = useState<{
    scenarioId: string;
    trajectory?: ScenarioTrajectory;
    uncertainty?: ScenarioUncertaintyQuantification;
  } | null>(null);
  const [trajectoryLoading, setTrajectoryLoading] = useState(false);

  const filtered = scenarios.filter((s) => {
    if (experimentFilter && s.experiment_id !== experimentFilter) return false;
    if (methodFilter !== "all" && s.generation_method !== methodFilter) return false;
    return true;
  });

  const activeId =
    selectedScenarioId && filtered.some((s) => s.id === selectedScenarioId)
      ? selectedScenarioId
      : filtered[0]?.id ?? null;

  useEffect(() => {
    if (!activeId) {
      setDetail(null);
      setTrajectoryFallback(null);
      return;
    }
    setAuditMessage(null);

    const localScenario = scenarios.find((s) => s.id === activeId);
    if (user && localScenario) {
      const sigMap = new Map(signals.map((sig) => [sig.id, sig]));
      const history = validationRecords.filter((v) => v.scenario_id === activeId);
      const linked = (localScenario.linked_signals ?? []).map((ls) => ({
        signal_id: ls.signal_id,
        relationship_description: ls.relationship_description,
        signal: sigMap.get(ls.signal_id) ?? null,
      }));
      setDetail({
        scenario: localScenario,
        validation_history: history,
        linked_signals: linked,
      });

      if (
        !localScenario.assembled_data.trajectory ||
        !localScenario.assembled_data.uncertainty_quantification
      ) {
        let cancelled = false;
        setTrajectoryLoading(true);
        fetch("/api/pipeline/scenario-trajectory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scenario: localScenario }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (
              out: {
                trajectory?: ScenarioTrajectory;
                uncertainty_quantification?: ScenarioUncertaintyQuantification;
              } | null
            ) => {
              if (!cancelled && out) {
                setTrajectoryFallback({
                  scenarioId: activeId,
                  trajectory: out.trajectory,
                  uncertainty: out.uncertainty_quantification,
                });
              }
            }
          )
          .catch(() => undefined)
          .finally(() => {
            if (!cancelled) setTrajectoryLoading(false);
          });
        return () => {
          cancelled = true;
        };
      }
      setTrajectoryLoading(false);
      return;
    }

    setTrajectoryLoading(false);
    fetch(`/api/scenarios/${activeId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ScenarioDetailResponse | null) => setDetail(data))
      .catch(() => setDetail(null));
  }, [activeId, user, scenarios, signals, validationRecords]);

  async function handleReAudit() {
    if (!activeId || !detail) return;
    const res = await fetch("/api/pipeline/audit-scenario", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenario_id: activeId,
        payload: detail.scenario.assembled_data.scenario,
        structured_data: detail.scenario.structured_data,
      }),
    });
    const data = await res.json();
    setAuditMessage(
      `Re-audit completed: ${data.passed ? "PASSED" : "FAILED"} (${data.termination_reason}, repairs=${data.repairs_applied})`
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-3 lg:col-span-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Scenarios ({filtered.length})
            </h2>
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="rounded border border-slate-300 px-2 py-1 text-xs"
            >
              <option value="all">All methods</option>
              <option value="speculative">speculative</option>
              <option value="evidence_based">evidence_based</option>
              <option value="genetic">genetic</option>
              <option value="multi_asi">multi_asi</option>
            </select>
          </div>
          {experimentFilter && (
            <div className="mb-3 flex items-center justify-between rounded bg-indigo-50 px-2.5 py-1.5 text-xs text-indigo-800">
              <span>Filtered to 1 experiment</span>
              <button
                type="button"
                onClick={onClearExperimentFilter}
                className="font-medium underline"
              >
                Clear
              </button>
            </div>
          )}
          <div className="max-h-[640px] space-y-2 overflow-y-auto pr-1">
            {filtered.map((sc) => {
              const selected = sc.id === activeId;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => onSelectScenario(sc.id)}
                  className={`w-full rounded-md border p-3 text-left transition ${
                    selected
                      ? "border-indigo-500 bg-indigo-50/50"
                      : "border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      {sc.title}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        sc.status === "validated"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {sc.status}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-2 font-mono text-[11px] text-slate-500">
                    <span>{sc.generation_method}</span>
                    <span>seed={sc.random_seed ?? "—"}</span>
                    <span>{sc.assembled_data.scenario.target_horizon_years}y</span>
                    <span className="truncate">
                      {sc.model_name}
                      {typeof sc.assembled_data.provenance?.llm_temperature === "number" &&
                      !/deterministic|template|mock|synthesizer/i.test(sc.model_name)
                        ? ` (T=${Number.isInteger(sc.assembled_data.provenance.llm_temperature * 10) ? sc.assembled_data.provenance.llm_temperature.toFixed(1) : sc.assembled_data.provenance.llm_temperature.toFixed(2)})`
                        : ""}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="lg:col-span-8">
        {!detail ? (
          <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Select a scenario to inspect its narrative, 10-dimension parameters, provenance, and validation record.
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-lg border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-slate-500">
                    <span>{detail.scenario.generation_method}</span>
                    <span>•</span>
                    <span>seed={detail.scenario.random_seed ?? "none"}</span>
                    <span>•</span>
                    <span>
                      generator/LLM={detail.scenario.model_name}
                      {/deterministic|template|mock|synthesizer/i.test(
                        detail.scenario.model_name
                      )
                        ? detail.scenario.assembled_data.provenance?.ollama_fallback_triggered
                          ? " (offline fallback — deterministic template)"
                          : " (offline fallback — no LLM)"
                        : ` (Ollama LLM${
                            typeof detail.scenario.assembled_data.provenance?.llm_temperature ===
                            "number"
                              ? `, T=${
                                  Number.isInteger(
                                    detail.scenario.assembled_data.provenance.llm_temperature * 10
                                  )
                                    ? detail.scenario.assembled_data.provenance.llm_temperature.toFixed(1)
                                    : detail.scenario.assembled_data.provenance.llm_temperature.toFixed(2)
                                }`
                              : ""
                          })`}
                    </span>
                    <span>•</span>
                    <span>prompt={detail.scenario.prompt_version}</span>
                  </div>
                  <h2 className="mt-1 text-lg font-semibold text-slate-900">
                    {detail.scenario.assembled_data.scenario.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={handleReAudit}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <FileSearch className="h-3.5 w-3.5" />
                  Re-Audit Rules
                </button>
              </div>

              {auditMessage && (
                <div className="mt-3 rounded border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-800">
                  {auditMessage}
                </div>
              )}

              <p className="mt-4 text-sm leading-relaxed text-slate-700">
                {detail.scenario.assembled_data.scenario.executive_summary}
              </p>

              <div className="mt-4 flex flex-wrap gap-1.5">
                {detail.scenario.assembled_data.scenario.regime_tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Chronological Narrative Arcs
                </h3>
                <div className="space-y-3 text-xs leading-relaxed text-slate-700">
                  {(
                    [
                      ["Catalyst", detail.scenario.assembled_data.scenario.narrative_arcs.catalyst],
                      ["Acceleration", detail.scenario.assembled_data.scenario.narrative_arcs.acceleration],
                      ["Inflection Point", detail.scenario.assembled_data.scenario.narrative_arcs.inflection_point],
                      ["Stabilization", detail.scenario.assembled_data.scenario.narrative_arcs.stabilization],
                    ] as const
                  ).map(([label, text]) => (
                    <div key={label}>
                      <div className="font-semibold text-slate-900">{label}</div>
                      <p className="mt-0.5">{text}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Systemic Implications & Wildcards
                </h3>
                <div className="space-y-3 text-xs leading-relaxed text-slate-700">
                  {(
                    [
                      ["Economic", detail.scenario.assembled_data.scenario.implications.economic],
                      ["Geopolitical", detail.scenario.assembled_data.scenario.implications.geopolitical],
                      ["Societal", detail.scenario.assembled_data.scenario.implications.societal],
                      ["Alignment", detail.scenario.assembled_data.scenario.implications.alignment],
                    ] as const
                  ).map(([label, text]) => (
                    <div key={label}>
                      <div className="font-semibold text-slate-900">{label}</div>
                      <p className="mt-0.5">{text}</p>
                    </div>
                  ))}
                  <div className="border-t border-slate-100 pt-2">
                    <div className="font-semibold text-slate-900">Wildcards</div>
                    <ul className="mt-1 list-disc space-y-1 pl-4">
                      {detail.scenario.assembled_data.scenario.wildcards.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </div>

            <ScenarioTrajectoryPanel
              trajectory={
                detail.scenario.assembled_data.trajectory ??
                (trajectoryFallback?.scenarioId === detail.scenario.id
                  ? trajectoryFallback.trajectory
                  : undefined)
              }
              uncertainty={
                detail.scenario.assembled_data.uncertainty_quantification ??
                (trajectoryFallback?.scenarioId === detail.scenario.id
                  ? trajectoryFallback.uncertainty
                  : undefined)
              }
              loading={trajectoryLoading}
            />

            {detail.scenario.generation_method === "genetic" &&
              detail.scenario.assembled_data.provenance && (
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <Dna className="h-3.5 w-3.5 text-amber-600" />
                    Evolutionary Lineage & Gene Mutation Diff
                  </h3>

                  <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
                    <div className="rounded border border-slate-200 bg-slate-50 p-3">
                      <div className="font-semibold text-slate-900">
                        Breeding & Parent Genome Inheritance
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-600">
                        gen={detail.scenario.assembled_data.provenance.generation ?? 1} ·{" "}
                        {detail.scenario.assembled_data.provenance.operator ?? "evolved"} ·{" "}
                        {detail.scenario.assembled_data.provenance.crossover_strategy ?? "domain_splice"}
                      </div>

                      {detail.scenario.assembled_data.provenance.parent_titles && (
                        <div className="mt-2 space-y-1 text-[11px] text-slate-700">
                          {detail.scenario.assembled_data.provenance.parent_titles.map(
                            (pTitle, idx) => {
                              const parentId =
                                detail.scenario.assembled_data.provenance
                                  ?.parent_scenario_ids?.[idx];
                              const domains =
                                idx === 0
                                  ? detail.scenario.assembled_data.provenance
                                      ?.inherited_from_parent_a
                                  : detail.scenario.assembled_data.provenance
                                      ?.inherited_from_parent_b;
                              return (
                                <div key={`${pTitle}-${idx}`}>
                                  <span className="font-semibold">
                                    Parent {idx === 0 ? "A" : "B"}:
                                  </span>{" "}
                                  {parentId && scenarios.some((s) => s.id === parentId) ? (
                                    <button
                                      type="button"
                                      onClick={() => onSelectScenario(parentId)}
                                      className="text-indigo-700 hover:underline"
                                    >
                                      {pTitle}
                                    </button>
                                  ) : (
                                    <span>{pTitle}</span>
                                  )}
                                  {domains && domains.length > 0 && (
                                    <div className="font-mono text-[10px] text-slate-500">
                                      domains: {domains.join(", ")}
                                    </div>
                                  )}
                                </div>
                              );
                            }
                          )}
                        </div>
                      )}

                      {detail.scenario.assembled_data.provenance.fitness && (
                        <div className="mt-2 border-t border-slate-200 pt-2 font-mono text-[11px] tabular-nums text-slate-700">
                          fitness=
                          {detail.scenario.assembled_data.provenance.fitness.composite.toFixed(
                            3
                          )}{" "}
                          · novelty=
                          {detail.scenario.assembled_data.provenance.fitness.novelty.toFixed(
                            3
                          )}{" "}
                          · consist.=
                          {detail.scenario.assembled_data.provenance.fitness.consistency.toFixed(
                            3
                          )}
                        </div>
                      )}
                    </div>

                    <div className="rounded border border-slate-200 bg-slate-50 p-3">
                      <div className="font-semibold text-slate-900">
                        Gene Mutations (
                        {detail.scenario.assembled_data.provenance.mutations_applied
                          ?.length ?? 0}
                        )
                      </div>
                      {(detail.scenario.assembled_data.provenance.mutations_applied
                        ?.length ?? 0) === 0 ? (
                        <div className="mt-1.5 text-[11px] text-slate-500">
                          No point mutations applied (pure crossover).
                        </div>
                      ) : (
                        <div className="mt-1.5 max-h-36 space-y-1 overflow-y-auto font-mono text-[11px] tabular-nums">
                          {detail.scenario.assembled_data.provenance.mutations_applied?.map(
                            (mut, idx) => (
                              <div
                                key={`${mut.path}-${idx}`}
                                className="flex items-center justify-between gap-2 text-slate-700"
                              >
                                <span className="truncate">{mut.path}</span>
                                <span className="whitespace-nowrap shrink-0 text-amber-800">
                                  {String(mut.from)} → {String(mut.to)}
                                </span>
                              </div>
                            )
                          )}
                        </div>
                      )}

                      {(detail.scenario.assembled_data.provenance.parameter_repairs
                        ?.length ?? 0) > 0 && (
                        <div className="mt-2 border-t border-slate-200 pt-1.5 text-[10px] text-slate-500">
                          Repairs:{" "}
                          {detail.scenario.assembled_data.provenance.parameter_repairs?.join(
                            "; "
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

            {detail.scenario.assembled_data.provenance?.multi_asi && (
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <Network className="h-3.5 w-3.5 text-violet-600" />
                    Multi-ASI Ecosystem & Interaction Topology
                  </h3>
                  {(detail.scenario.assembled_data.provenance.multi_asi.source_scenario_ids
                    ?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                      <span>Source scenarios:</span>
                      {detail.scenario.assembled_data.provenance.multi_asi.source_scenario_ids?.map(
                        (sid) => {
                          const src = scenarios.find((s) => s.id === sid);
                          return src ? (
                            <button
                              key={sid}
                              type="button"
                              onClick={() => onSelectScenario(sid)}
                              className="font-medium text-indigo-700 hover:underline"
                            >
                              {src.title.slice(0, 32)}
                            </button>
                          ) : null;
                        }
                      )}
                    </div>
                  )}
                </div>
                <MultiAsiTopology
                  composition={detail.scenario.assembled_data.provenance.multi_asi}
                />
              </div>
            )}

            {detail.linked_signals.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <Link2 className="h-3.5 w-3.5 text-indigo-600" />
                  Evidence Signal Provenance ({detail.linked_signals.length})
                </h3>
                <div className="space-y-2">
                  {detail.linked_signals.map((link) => (
                    <div
                      key={link.signal_id}
                      className="rounded border border-slate-200 bg-slate-50 p-3 text-xs"
                    >
                      <div className="font-medium text-slate-900">
                        {link.signal?.title ?? link.signal_id}
                      </div>
                      <div className="mt-0.5 text-slate-600">
                        {link.relationship_description}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
                Validation History ({detail.validation_history.length} stage checks)
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {detail.validation_history.map((vr) => (
                  <div
                    key={vr.id}
                    className="rounded border border-slate-200 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        {vr.validator_name}
                      </span>
                      {vr.passed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-rose-600" />
                      )}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500">
                      stage={vr.validation_stage} • iter={vr.correction_iteration}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600">
                      {vr.errors.length} errors, {vr.warnings.length} warnings
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                10-Dimension Trajectory Parameters
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {Object.entries(detail.scenario.structured_data).map(
                  ([section, values]) => (
                    <div
                      key={section}
                      className="rounded border border-slate-200 bg-slate-50 p-3"
                    >
                      <div className="font-mono text-[11px] font-semibold text-indigo-700">
                        {section}
                      </div>
                      <div className="mt-1.5 space-y-1 text-xs">
                        {Object.entries(values).map(([k, v]) => (
                          <div key={k} className="flex justify-between gap-2">
                            <span className="text-slate-600">{k}</span>
                            <span className="font-mono font-medium text-slate-900">
                              {String(v)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
