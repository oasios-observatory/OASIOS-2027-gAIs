import { EPISTEMIC_BASIS } from "../utils/epistemicInterpretation";
import { PARAMETER_IMPACT_MAP } from "../../server/parameterImpactMap";
import type { ScenarioUncertaintyQuantification, SignalItem } from "../types";
import { useState } from "react";
import {
  PARAMETER_LABELS,
  getParameterLabel,
  formatParameterValue,
} from "../utils/parameterLabels";
import {
  claimKey,
  reviewGroups,
  reviews,
  stances,
  type Review,
} from "../utils/evidenceReview";
import type { Doc } from "../utils/discovery";
import type { ParameterTrace } from "../../server/evidenceTrace";
import { go } from "../utils/workflow";

export function ReviewEditor({
  claims,
  raw,
  suggested,
  hypothesis,
  save,
}: {
  claims: Review[];
  raw?: string;
  suggested?: string;
  hypothesis?: string;
  save: (r: Review) => void;
}) {
  const [path, choose] = useState(suggested ?? "");
  const [claim, write] = useState(hypothesis ?? "");
  const [reviewer, sign] = useState("");
  const [reason, explain] = useState("");
  const [stance, decide] = useState<Review["stance"]>("Ambiguous");
  let history: Review[];
  try {
    history = reviews(raw);
  } catch {
    return (
      <p role="alert">
        Unreadable review history. Export the workspace before correcting the
        imported notes.
      </p>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border border-teal-200 bg-teal-50/40 p-4">
      <h3>Link evidence to a parameter</h3>
      <p className="text-xs">
        Assess one specific claim. Saving the same claim and parameter revises
        this document’s assessment and retains its history.
      </p>
      {claims.length > 0 && (
        <label className="block">
          Reuse a workspace claim
          <select
            className="block w-full"
            value=""
            onChange={(e) => {
              const r = claims.find((c) => claimKey(c) === e.target.value);
              if (r) {
                choose(r.path);
                write(r.claim);
              }
            }}
          >
            <option value="">Choose an existing claim</option>
            {claims.map((c) => (
              <option key={claimKey(c)} value={claimKey(c)}>
                {getParameterLabel(c.path)} · {c.claim}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        Parameter
        <select
          aria-label="Parameter"
          className="block w-full"
          value={path}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Choose a parameter</option>
          {Object.values(PARAMETER_LABELS).map((p) => (
            <option value={p.path} key={p.path}>
              {p.group} · {p.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        Claim
        <input
          className="block w-full"
          value={claim}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      <label>
        Assessment{" "}
        <select
          aria-label="Assessment"
          value={stance}
          onChange={(e) => decide(e.target.value as Review["stance"])}
        >
          {stances.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <label className="block">
        Evidence and reasoning
        <textarea
          className="block w-full rounded border border-slate-300 p-2"
          value={reason}
          onChange={(e) => explain(e.target.value)}
        />
      </label>
      <label className="block">
        Reviewer ID{" "}
        <input value={reviewer} onChange={(e) => sign(e.target.value)} />
      </label>
      <button
        className="disabled:opacity-50"
        disabled={!path || !claim.trim() || !reason.trim() || !reviewer.trim()}
        onClick={() => {
          save({
            path,
            claim: claim.trim(),
            stance,
            rationale: reason.trim(),
            reviewer: reviewer.trim(),
            recorded: new Date().toISOString(),
          });
          explain("");
        }}
      >
        Save assessment
      </button>
      {history.length > 0 && (
        <details>
          <summary className="cursor-pointer">
            Review history · {history.length}
          </summary>
          {[...history].reverse().map((r, i) => (
            <div key={i} className="mt-2 border-t py-2">
              <p>
                {getParameterLabel(r.path)} ·{" "}
                {r.withdrawn ? "Withdrawn" : r.stance} · {r.claim}
              </p>
              <p>{r.rationale}</p>
              <small>
                {r.reviewer} · {r.recorded}
              </small>
              <div>
                <button
                  onClick={() => {
                    choose(r.path);
                    write(r.claim);
                    decide(r.stance);
                    explain(r.rationale);
                  }}
                >
                  Load for revision
                </button>
                {!r.withdrawn &&
                  !history
                    .slice(history.length - i)
                    .some((v) => claimKey(v) === claimKey(r)) && (
                    <button
                      disabled={!reviewer.trim()}
                      title="Enter a reviewer ID to withdraw"
                      onClick={() =>
                        save({
                          ...r,
                          withdrawn: true,
                          reviewer: reviewer.trim(),
                          recorded: new Date().toISOString(),
                        })
                      }
                    >
                      Withdraw
                    </button>
                  )}
              </div>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

export function ReviewLedger({
  docs,
  notes,
  links,
  inspect,
}: {
  docs: Doc[];
  notes: Record<string, Record<string, string>>;
  links: Record<string, string>;
  inspect: (id: string) => void;
}) {
  const [only, filter] = useState(false);
  const { rows, invalid } = reviewGroups(docs, notes, links);
  return (
    <section className="space-y-3">
      <h3>
        Parameter evidence · {rows.length}{" "}
        {rows.length === 1 ? "claim" : "claims"} ·{" "}
        {rows.filter((r) => r.conflict).length} contested
      </h3>
      <p>
        All workspace documents, regardless of search filters. Counts show the
        latest review per document and claim. Linked events can share sources.
        Reviews leave model inputs unchanged.
      </p>
      {invalid.length > 0 && (
        <p role="alert">Unreadable histories excluded · {invalid.join(", ")}</p>
      )}
      <label>
        <input
          type="checkbox"
          checked={only}
          onChange={(e) => filter(e.target.checked)}
        />{" "}
        Contested claims only
      </label>
      {!rows.length && (
        <p>Select a document below and save an assessment to begin.</p>
      )}
      {rows
        .filter((r) => !only || r.conflict)
        .map((g) => {
          const first = g.items[0].review;
          return (
            <details key={g.key} className="rounded-lg border p-3">
              <summary className="cursor-pointer">
                <strong>{getParameterLabel(first.path)}</strong> · {first.claim}
                {g.conflict && (
                  <span className="ml-2 rounded bg-amber-100 px-2 text-amber-900">
                    Contested
                  </span>
                )}
                <p className="mt-1 text-xs">
                  {stances.map((s, i) => s + " " + g.counts[i]).join(" · ")} ·{" "}
                  {g.events} {g.events === 1 ? "event" : "events"} · {g.sources}{" "}
                  identified source groups
                </p>
              </summary>
              {g.items.map(({ doc, review, event, sourceGroup }) => (
                <div key={doc.id} className="mt-3 break-words border-t pt-2">
                  <strong>{review.stance}</strong> · {doc.title}
                  <p>{review.rationale}</p>
                  <p className="text-xs">
                    {doc.source_name} · {sourceGroup || "Ungrouped"} · {event} ·{" "}
                    {review.reviewer} · {review.recorded}
                  </p>
                  <button onClick={() => inspect(doc.id)}>
                    Inspect document
                  </button>
                  <button
                    onClick={() => {
                      sessionStorage.setItem(
                        "signal-test",
                        JSON.stringify({
                          id: doc.id,
                          title: doc.title,
                          path: review.path,
                        }),
                      );
                      go("controlled", "mode=manual&signal=1");
                    }}
                  >
                    Test parameter
                  </button>
                </div>
              ))}
            </details>
          );
        })}
    </section>
  );
}

export function TracePanel({
  trace,
  uncertainty,
  uncertaintySource,
  signals,
}: {
  trace?: ParameterTrace[];
  uncertainty?: ScenarioUncertaintyQuantification;
  uncertaintySource: string;
  signals: Array<{ signal_id: string; signal: SignalItem | null }>;
}) {
  const [filter, setFilter] = useState("all");
  if (
    !Array.isArray(trace) ||
    !trace.length ||
    !trace.every(
      (t) =>
        t &&
        typeof t.path === "string" &&
        [t.prior, t.applied, t.positive_mass, t.negative_mass].every(
          Number.isFinite,
        ) &&
        (t.disagreement === null || Number.isFinite(t.disagreement)) &&
        Array.isArray(t.contributions) &&
        t.contributions.every(
          (c) =>
            c &&
            Number.isFinite(c.weight) &&
            [
              c.title,
              c.source,
              c.signal_id,
              c.direction,
              c.rationale,
              c.independence_group,
            ].every((v) => typeof v === "string"),
        ),
    )
  )
    return (
      <p className="mt-2 text-xs">
        Parameter evidence trace unavailable for this record.
      </p>
    );
  const opposing = (t: ParameterTrace) =>
    t.positive_mass > 0 && t.negative_mass > 0;
  const rows = trace
    .filter((row) => filter === "all" ||
      (filter === "opposing" ? opposing(row) :
        filter === "linked" ? row.contributions.length > 0 : row.contributions.length === 0))
    .sort((a, b) => Number(opposing(b)) - Number(opposing(a)));
  const entries = new Map<string, ScenarioUncertaintyQuantification["entries"][number]>();
  if (Array.isArray(uncertainty?.entries)) {
    for (const entry of uncertainty.entries) {
      if (entry) entries.set(`${entry.section}.${entry.field}`, entry);
    }
  };
  const linkedSignals = new Map(signals.map(({ signal_id, signal }) => [signal_id, signal]));

  return (
    <details className="mt-3 rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        Parameter evidence ·{" "}
        {trace.filter((t) => t.contributions.length).length} of {trace.length}{" "}
        numeric inputs linked · {trace.filter(opposing).length} with opposing
        directions
      </summary>
      <p className="my-2 text-xs">
        Automated directions describe increases and decreases in model inputs.
        These weights precede model gains. Disagreement ranges from 0 for one
        direction to 1 for balanced weights and is unavailable when directional
        mass is zero. Sampling and constraints also affect applied values.
        Categorical conditioning and indirect effects fall outside this numeric trace.
      </p>
      <label className="my-3 flex flex-wrap items-center gap-2 text-xs font-medium">
        Show inputs
        <select className="rounded border border-slate-300 bg-white p-1.5" value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="all">All traced inputs</option>
          <option value="opposing">Opposing directions</option>
          <option value="linked">With signal annotations</option>
          <option value="unlinked">Without signal annotations</option>
        </select>
        <span role="status">{rows.length} shown</span>
      </label>
      {rows.length === 0 && <p className="text-xs">No traced inputs match this filter.</p>}
      {rows.map((t) => {
        const entry = entries.get(t.path);
        const source = entry?.epistemic_source;
        const basis = source && EPISTEMIC_BASIS[source];
        return (
          <details className="border-t py-2" key={t.path}>
            <summary className="cursor-pointer">
              {getParameterLabel(t.path)} · prior{" "}
              {formatParameterValue(t.path, t.prior)} → applied{" "}
              {formatParameterValue(t.path, t.applied)}
              {" · "}{basis?.label ?? "Basis unavailable"}
              {opposing(t) && (
                <strong className="text-amber-800">
                  {" "}
                  · Opposing directions
                </strong>
              )}
            </summary>
            {basis && <p className="my-2 text-xs">{basis.description} {uncertaintySource} uncertainty.</p>}
            {entry && Number.isFinite(entry.lower_bound) && Number.isFinite(entry.upper_bound) && (
              <p className="my-2 text-xs">Model range · {formatParameterValue(t.path, entry.lower_bound)} to {formatParameterValue(t.path, entry.upper_bound)} · Support count {entry.support_count ?? "unavailable"}</p>
            )}
            {PARAMETER_IMPACT_MAP[t.path]?.note && (
              <p className="my-2 text-xs">Declared model role · {PARAMETER_IMPACT_MAP[t.path].note}</p>
            )}
            <p className="my-2 text-xs">
              Positive {t.positive_mass.toFixed(4)} · Negative{" "}
              {t.negative_mass.toFixed(4)} · Disagreement{" "}
              {t.disagreement?.toFixed(3) ?? "Unavailable"}
            </p>
            {!t.contributions.length && <p>No direct signal annotation.</p>}
            {t.contributions.map((c, i) => {
              const signal = linkedSignals.get(c.signal_id);
              const url = signal?.source_url;
              return (
                <div className="my-2 break-words border-l-2 pl-3 text-xs" key={i}>
                  <strong>{c.direction} · {c.weight.toFixed(4)}</strong>{" "}
                  · {c.title}
                  <p>{c.rationale}</p>
                  <p>Source {c.source} · Group {c.independence_group} · ID {c.signal_id}</p>
                  {signal && (
                    <details className="mt-1">
                      <summary className="cursor-pointer font-medium">Signal record</summary>
                      <p>Linked workspace record. Its current contents may differ from the generation snapshot.</p>
                      {signal.collection_date && <p>Collected {signal.collection_date}</p>}
                      {signal.publication_date && <p>Published {signal.publication_date}</p>}
                      {signal.description && <p>{signal.description}</p>}
                      {url && /^https?:\/\//i.test(url) && (
                        <a className="text-indigo-700 underline" href={url} target="_blank" rel="noopener noreferrer">Open source</a>
                      )}
                    </details>
                  )}
                </div>
              );
            })}
          </details>
        );
      })}
    </details>
  );
}
