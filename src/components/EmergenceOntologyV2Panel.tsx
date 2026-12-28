import { useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Copy, GitCompare, Plus, Trash2 } from "lucide-react";
import type { ScenarioItem } from "../types";
import {
  CANONICAL_V2_ARCHETYPES,
  compareEmergenceScenarios,
  EMERGENCE_STATUS_VALUES,
  EMERGENCE_VISIBILITY_VALUES,
  OBSERVER_BELIEF_VALUES,
  TEMPORAL_STANCE_VALUES,
  validateEmergenceOntologyV2,
  type EmergenceOntologyV2,
  type EmergenceStatusV2,
  type EmergenceVisibilityV2,
  type ObserverBeliefStatusV2,
  type TemporalStanceV2,
} from "../utils/emergenceOntologyV2";

export function EmergenceOntologyV2Panel({ scenarios }: { scenarios: ScenarioItem[] }) {
  const [draft, setDraft] = useState<EmergenceOntologyV2>(
    () => structuredClone(CANONICAL_V2_ARCHETYPES[1].ontology),
  );
  const [copied, setCopied] = useState(false);

  const validation = useMemo(() => validateEmergenceOntologyV2(draft), [draft]);

  const comparisonRows = useMemo(() => {
    const sampleV1 = scenarios.slice(0, 2).map((sc) => ({
      id: sc.id,
      title: sc.title,
      emergence_ontology_v2: null,
    }));
    const archetypeItems = CANONICAL_V2_ARCHETYPES.map((a) => ({
      id: a.id,
      title: `${a.title} (example)`,
      emergence_ontology_v2: a.ontology,
    }));
    return compareEmergenceScenarios([
      ...archetypeItems,
      ...(validation.ok
        ? [{ id: "custom-draft", title: "Your custom v2 draft", emergence_ontology_v2: draft }]
        : []),
      ...sampleV1,
    ]);
  }, [scenarios, draft, validation.ok]);

  function updateBelief(
    index: number,
    patch: Partial<EmergenceOntologyV2["observer_beliefs"][number]>,
  ) {
    setDraft((prev) => ({
      ...prev,
      observer_beliefs: prev.observer_beliefs.map((b, i) =>
        i === index ? { ...b, ...patch } : b,
      ),
    }));
  }

  function addBelief() {
    setDraft((prev) => ({
      ...prev,
      observer_beliefs: [
        ...prev.observer_beliefs,
        {
          actor_group: "Independent auditors",
          belief_status: "uncertain",
          confidence: 0.5,
          evidence_basis: "Pending external evaluation logs.",
          source_refs: [],
        },
      ],
    }));
  }

  function removeBelief(index: number) {
    setDraft((prev) => ({
      ...prev,
      observer_beliefs: prev.observer_beliefs.filter((_, i) => i !== index),
    }));
  }

  async function handleCopyJson() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(draft, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be restricted in iframe environments.
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[#102a43]">
            <GitCompare size={16} aria-hidden="true" className="text-teal-700" />
            Extended Emergence Ontology 2.0 (Additive Preview)
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Represents emerged, not emerged, and unresolved status; covert, hidden-by-humans, announced, or N/A visibility; group-level observer beliefs with evidence; and past, present, or future timelines. Existing v1 scenarios load unchanged with zero fields inferred.
          </p>
        </div>
        <span className="rounded border border-teal-200 bg-teal-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-teal-900">
          v1 frozen · v2 opt-in
        </span>
      </div>

      {/* Comparison Matrix */}
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-3 py-2 font-medium">Scenario / Template</th>
              <th className="px-3 py-2 font-medium">Version</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Visibility</th>
              <th className="px-3 py-2 font-medium">Timeline</th>
              <th className="px-3 py-2 font-medium">Disputed?</th>
              <th className="px-3 py-2 font-medium">Observer Beliefs</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {comparisonRows.map((row) => (
              <tr key={row.id} className={row.ontology_version === "1.0" ? "bg-slate-50/50 text-slate-500" : ""}>
                <td className="px-3 py-2 font-medium text-slate-900">{row.title}</td>
                <td className="px-3 py-2 font-mono text-[10.5px]">{row.ontology_version}</td>
                <td className="px-3 py-2 font-mono text-[10.5px]">
                  {row.emergence_status === "not_recorded_v1" ? "Not recorded (v1)" : row.emergence_status}
                </td>
                <td className="px-3 py-2 font-mono text-[10.5px]">
                  {row.visibility === "not_recorded_v1" ? "Not recorded (v1)" : row.visibility}
                </td>
                <td className="px-3 py-2 font-mono text-[10.5px] tabular-nums">
                  {row.temporal_stance === "not_recorded_v1"
                    ? "Not recorded (v1)"
                    : `${row.temporal_stance}${row.offset_years !== null ? ` (${row.offset_years >= 0 ? "+" : ""}${row.offset_years}y)` : ""}`}
                </td>
                <td className="px-3 py-2 text-[11px]">
                  {row.disputed === null ? (
                    <span className="text-slate-400">n/a</span>
                  ) : row.disputed ? (
                    <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-medium text-amber-900">
                      Yes
                    </span>
                  ) : (
                    <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-900">
                      No
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-[11px] text-slate-600">{row.belief_summary}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Interactive v2 Draft Builder & Validator */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-[#102a43]">
            Interactive v2 Record Builder &amp; Consistency Checker
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {CANONICAL_V2_ARCHETYPES.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setDraft(structuredClone(a.ontology))}
                className="rounded border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-medium text-slate-700 hover:border-teal-500 cursor-pointer"
              >
                Load: {a.title}
              </button>
            ))}
            <button
              type="button"
              disabled={!validation.ok}
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1 rounded bg-[#102a43] px-2.5 py-1 text-[10.5px] font-medium text-white hover:bg-[#1f3f5d] disabled:opacity-40 cursor-pointer"
            >
              <Copy size={11} aria-hidden="true" />
              {copied ? "Copied JSON" : "Copy v2 JSON"}
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-4 text-xs">
          <label className="block font-medium text-slate-700">
            Emergence status
            <select
              value={draft.emergence_status}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  emergence_status: e.target.value as EmergenceStatusV2,
                }))
              }
              className="mt-1 block w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
            >
              {EMERGENCE_STATUS_VALUES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="block font-medium text-slate-700">
            Visibility
            <select
              value={draft.visibility}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  visibility: e.target.value as EmergenceVisibilityV2,
                }))
              }
              className="mt-1 block w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
            >
              {EMERGENCE_VISIBILITY_VALUES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="block font-medium text-slate-700">
            Timeline stance
            <select
              value={draft.timeline.temporal_stance}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  timeline: {
                    ...prev.timeline,
                    temporal_stance: e.target.value as TemporalStanceV2,
                  },
                }))
              }
              className="mt-1 block w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
            >
              {TEMPORAL_STANCE_VALUES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="block font-medium text-slate-700">
            Offset years (neg=past, 0=now)
            <input
              type="number"
              step="0.25"
              value={draft.timeline.offset_years ?? ""}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  timeline: {
                    ...prev.timeline,
                    offset_years: e.target.value === "" ? null : Number(e.target.value),
                  },
                }))
              }
              className="mt-1 block w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono tabular-nums"
            />
          </label>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-700">
              Observer Beliefs ({draft.observer_beliefs.length})
            </span>
            <button
              type="button"
              onClick={addBelief}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10.5px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Plus size={11} aria-hidden="true" />
              Add actor group
            </button>
          </div>
          {draft.observer_beliefs.map((belief, idx) => (
            <div
              key={idx}
              className="grid gap-2 rounded border border-slate-200 bg-white p-2.5 sm:grid-cols-12 text-[11px]"
            >
              <input
                type="text"
                aria-label="Actor group"
                value={belief.actor_group}
                onChange={(e) => updateBelief(idx, { actor_group: e.target.value })}
                className="sm:col-span-3 rounded border border-slate-300 px-2 py-1"
                placeholder="Actor group"
              />
              <select
                aria-label="Belief status"
                value={belief.belief_status}
                onChange={(e) =>
                  updateBelief(idx, { belief_status: e.target.value as ObserverBeliefStatusV2 })
                }
                className="sm:col-span-3 rounded border border-slate-300 px-2 py-1"
              >
                {OBSERVER_BELIEF_VALUES.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
              <input
                type="number"
                aria-label="Belief confidence"
                min="0"
                max="1"
                step="0.05"
                value={belief.confidence}
                onChange={(e) => updateBelief(idx, { confidence: Number(e.target.value) })}
                className="sm:col-span-1 rounded border border-slate-300 px-1.5 py-1 font-mono tabular-nums"
              />
              <input
                type="text"
                aria-label="Evidence basis"
                value={belief.evidence_basis}
                onChange={(e) => updateBelief(idx, { evidence_basis: e.target.value })}
                className="sm:col-span-4 rounded border border-slate-300 px-2 py-1"
                placeholder="Evidence basis"
              />
              <button
                type="button"
                aria-label={`Remove ${belief.actor_group}`}
                onClick={() => removeBelief(idx)}
                className="sm:col-span-1 inline-flex items-center justify-center rounded border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
              >
                <Trash2 size={12} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>

        {validation.ok ? (
          <p className="inline-flex items-center gap-1.5 text-xs text-emerald-800">
            <CheckCircle2 size={14} aria-hidden="true" />
            Valid Ontology 2.0 record (status, visibility, beliefs, and timeline are consistent).
          </p>
        ) : (
          <div role="alert" className="rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertCircle size={14} aria-hidden="true" />
              Consistency issues detected:
            </div>
            <ul className="list-disc pl-5 space-y-0.5">
              {validation.errors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
