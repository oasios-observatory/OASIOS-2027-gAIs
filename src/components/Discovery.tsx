import { DiscoveryScoring } from "./DiscoveryScoring";
import { GlobalAtlas } from "./GlobalAtlas";
import { benchmarkQuerySupported, reviewPacket } from "../utils/discoveryBenchmark";
import { ReviewEditor, ReviewLedger } from "./EvidenceReview";
import { reviewGroups, reviewKey, reviews } from "../utils/evidenceReview";
import { useEffect, useState, useMemo, useRef } from "react";
import {
  rank,
  assess,
  matches,
  packs,
  languages,
  expanded,
  type Doc,
} from "../utils/discovery";
import { go } from "../utils/workflow";
import { getParameterLabel } from "../utils/parameterLabels";
import {
  buildDiscoveryBackup,
  parseDiscoveryBackup,
} from "../utils/discoveryBackup";
import {
  readDiscoveryDigest,
  readDiscoveryState,
  writeDiscoveryDigest,
  writeDiscoveryState,
} from "../services/discoveryStorage";
type Watch = {
  query: string;
  source: string;
  page: number;
  hours: number;
  last: number;
};
type State = {
  docs: Doc[];
  watch: Watch[];
  log: string[];
  links: Record<string, string>;
  notes: Record<string, Record<string, string>>;
};
const empty: State = { docs: [], watch: [], log: [], links: {}, notes: {} };
async function api(body: object) {
  const res = await fetch("/api/discovery", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = await res.json();
  if (!res.ok) throw Error(out.error);
  return out;
}
const day = 86400000;
export function Discovery({
  signals,
  scope,
  active,
}: {
  signals: Doc[];
  scope: string;
  active: boolean;
}) {
  const [state, set] = useState<State>(empty);
  const [hydratedScope, setHydratedScope] = useState<string | null>(null);
  const [neighbors, near] = useState<Record<string, string>>({});
  const [msg, status] = useState(""),
    [q, search] = useState(""),
    [lang, filter] = useState(""),
    [date, cut] = useState(""),
    [group, toggle] = useState(true),
    [source, pick] = useState("Crossref"),
    [tab, open] = useState("Search"),
    [id, select] = useState(""),
    [target, setTarget] = useState("en"),
    [model, setModel] = useState("Gemma3:4b"),
    [embed, setEmbed] = useState("bge-m3"),
    [scores, score] = useState<Record<string, number>>({}),
    [hours, schedule] = useState(0),
    [page, paginate] = useState(1),
    [hyp, hypothesis] = useState(""),
    [phase, stage] = useState(""),
    [showPipeline, setShowPipeline] = useState(true);
  const busy = useRef(false);
  const importRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    let cancelled = false;
    setHydratedScope(null);
    void readDiscoveryState<State>(scope, empty).then((res) => {
      if (cancelled) return;
      set(res.data ?? empty);
      setHydratedScope(scope);
      if (res.migrated) {
        status("Migrated Discovery data from browser localStorage into IndexedDB.");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [scope]);
  useEffect(() => {
    if (hydratedScope !== scope) return;
    void writeDiscoveryState(scope, state).then((backend) => {
      if (backend === "memory") {
        status("Browser storage full. Export your results before leaving.");
      }
    });
  }, [hydratedScope, scope, state]);
  const docs = useMemo(
    () =>
      [...signals, ...state.docs].map((d) => ({
        ...d,
        language: state.notes[d.id]?.language || d.language,
      })),
    [signals, state.docs, state.notes],
  );
  const rows = useMemo(
    () => (active ? rank(docs, q, date, state.links) : []),
    [active, docs, q, date, state.links],
  );
  const claims = useMemo(() => active && hydratedScope === scope
    ? reviewGroups(docs,state.notes,state.links).rows.map(g => g.items[0].review) : [],
    [active, hydratedScope, scope, docs, state.notes, state.links]);
  const events = new Set<string>();
  const filteredUngrouped = rows
    .filter(
      (r) =>
        (!lang || r.lang === lang) &&
        (!phase || (state.notes[r.d.id]?.stage || "Collected") === phase) &&
        (matches(r.d, q) ||
          (!/[:()]|\b(?:NOT|AND|OR)\b/.test(q) && scores[r.d.id] > 0.4)),
    )
    .sort(
      (a, b) =>
        (scores[b.d.id] || 0) - (scores[a.d.id] || 0) ||
        b.bm - a.bm ||
        b.priority - a.priority,
    );
  const result = filteredUngrouped.filter((r) => {
    if (group && events.has(r.event)) return false;
    events.add(r.event);
    return true;
  });
  const current = result.find((r) => r.d.id === id) ?? result[0];
  const doc = current?.d;
  const note = state.notes[doc?.id] ?? {};
  function annotate(k: string, v: string) {
    set((s) => ({
      ...s,
      notes: { ...s.notes, [doc.id]: { ...s.notes[doc.id], [k]: v } },
    }));
  }
  async function run(fn: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    status("Working…");
    try {
      await fn();
      status("Completed");
    } catch (e) {
      status(String(e));
    } finally {
      busy.current = false;
    }
  }
  function collect(w: Watch) {
    return run(async () => {
      const { items, url }: { items: Doc[]; url: string } = await api(w);
      set((s) => {
        const known = new Set(
          [...signals, ...s.docs].map((d) => d.source_url || d.content_hash),
        );
        const added = items.filter((d) => {
          const k = d.source_url || d.content_hash;
          if (known.has(k)) return false;
          known.add(k);
          return true;
        });
        const log =
          new Date().toISOString() +
          " · " +
          items.length +
          " inspected · " +
          added.length +
          " new · " +
          url;
        return {
          ...s,
          docs: [...s.docs, ...added],
          watch: s.watch.map((v) => (v === w ? { ...v, last: Date.now() } : v)),
          log: [log, ...s.log].slice(0, 200),
        };
      });
    });
  }
  useEffect(() => {
    const timer = setInterval(() => {
      const w = state.watch.find(
        (w) => w.hours && Date.now() - w.last >= w.hours * 3600000,
      );
      if (w && !busy.current) {
        set((s) => ({
          ...s,
          watch: s.watch.map((v) => (v === w ? { ...v, last: Date.now() } : v)),
        }));
        void collect(w);
      }
    }, 60000);
    return () => clearInterval(timer);
  });
  if (!active) return null;
  const watch = { query: q, source, page, hours, last: Date.now() };
  const trend = Array.from({ length: 6 }, (_, index) => {
    const end =
      (date ? Date.parse(date) + day : Date.now()) - (5 - index) * 30 * day;
    const within = (v: string) =>
      Date.parse(v) < end && Date.parse(v) >= end - 30 * day;
    const all = new Set(rows.filter((r) => within(r.date)).map((r) => r.event))
      .size;
    const n = new Set(result.filter((r) => within(r.date)).map((r) => r.event))
      .size;
    return { end: new Date(end - day).toISOString().slice(0, 10), n, all };
  });
  const eventRows = rows.filter((r) => r.event === current?.event);
  const terms = new Map<string, number>(),
    pairs = new Map<string, number>();
  for (const r of result) {
    for (const t of r.set)
      if (t.length >= 6 && !r.topics.length)
        terms.set(t, (terms.get(t) || 0) + 1);
    for (const i of r.topics)
      for (const j of r.topics)
        if (i < j) {
          const k =
            packs[i][1].split("|")[0] + " × " + packs[j][1].split("|")[0];
          pairs.set(k, (pairs.get(k) || 0) + 1);
        }
  }
  const counts = (m: Map<string, number>) =>
    [...m]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([k, n]) => (
        <p key={k}>
          {k} · {n}
        </p>
      ));
  const metrics = assess(result, state.notes);
  const top = result.slice(0, 10);
  const judged = top.filter((r) =>
    ["Confirmed", "Disconfirmed"].includes(state.notes[r.d.id]?.stage),
  );
  const critical = judged.filter(
    (r) => state.notes[r.d.id].stage === "Confirmed",
  );
  async function semantic() {
    const vectors: number[][] = [];
    const values = [
      q,
      ...rows.map((r) => (r.d.title + " " + r.d.content).slice(0, 1800)),
    ];
    for (let i = 0; i < values.length; i += 16)
      vectors.push(
        ...(await api({
          task: "embed",
          model: embed,
          texts: values.slice(i, i + 16),
        })),
      );
    const [a, ...others] = vectors;
    const links: Record<string, string> = {};
    for (let i = 1; i < others.length; i++) {
      let best = 0.9;
      for (let j = 0; j < i; j++) {
        if (rows[i].lang === rows[j].lang || rows[i].event === rows[j].event)
          continue;
        const sim =
          others[i].reduce((n, x, k) => n + x * others[j][k], 0) /
          (Math.hypot(...others[i]) * Math.hypot(...others[j]) || 1);
        if (sim > best) {
          links[rows[i].d.id] = rows[j].d.id;
          best = sim;
        }
      }
    }
    near(links);
    score(
      Object.fromEntries(
        others.map((v, i) => [
          rows[i].d.id,
          v.reduce((n, x, k) => n + x * a[k], 0) /
            (Math.hypot(...a) * Math.hypot(...v) || 1),
        ]),
      ),
    );
  }
  async function download() {
    const digest = await readDiscoveryDigest<Record<string, unknown>>(scope);
    const payload = buildDiscoveryBackup({
      scope,
      state,
      digest,
      query: q,
      cutoff: date,
      results: result.map((r) => ({
        ...r,
        set: undefined,
        terms: undefined,
      })),
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
    );
    a.download = "oasios-discovery-backup.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    status("Exported versioned Discovery backup (watchlists, notes, links, and digest).");
  }
  async function handleImport(file: File | undefined) {
    if (!file) return;
    try {
      const raw = await file.text();
      const restored = parseDiscoveryBackup(raw);
      set(restored.state);
      search(restored.query);
      cut(restored.cutoff);
      if (restored.digest) {
        await writeDiscoveryDigest(scope, restored.digest);
      }
      status(
        `Imported ${restored.schemaVersion} backup (${restored.state.docs.length} doc(s), ${restored.state.watch.length} watchlist(s)${restored.digest ? ", digest restored" : ""}).`,
      );
    } catch (err) {
      status(err instanceof Error ? err.message : "Could not import discovery backup.");
    } finally {
      if (importRef.current) importRef.current.value = "";
    }
  }
  const stages = [
    "Collected",
    "Candidate",
    "Weak signal",
    "Emerging",
    "Confirmed",
    "Dormant",
    "Rejected",
    "Disconfirmed",
  ];
  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-700 [&_button]:rounded-lg [&_button]:border [&_button]:border-teal-200 [&_button]:px-3 [&_button]:py-2 [&_button]:text-teal-800 [&_button:hover]:bg-teal-50 [&_input]:min-w-0 [&_input]:rounded [&_input]:border [&_input]:border-slate-300 [&_input]:p-2 [&_select]:max-w-full [&_select]:rounded [&_select]:border [&_select]:p-2 [&_h3]:font-semibold">
      <header className="rounded-xl bg-[#102a43] p-5 text-white">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <small className="tracking-widest text-teal-300">
              OASIOS / HORIZON SCANNING
            </small>
            <h2 className="my-1.5 text-xl font-semibold">
              Global Signal Intelligence
            </h2>
            <p className="text-xs text-slate-200">
              {rows.length} documents · {new Set(rows.map((r) => r.event)).size}{" "}
              events · {new Set(rows.map((r) => r.lang)).size} languages ·{" "}
              {rows.filter((r) => (state.notes[r.d.id]?.country || "").trim()).length} geo-verified ·{" "}
              {result.length} shown
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPipeline((v) => !v)}
            className="!border-white/25 !bg-white/10 !text-white hover:!bg-white/20 text-xs font-medium"
          >
            {showPipeline ? "Hide pipeline guide" : "Show pipeline guide"}
          </button>
        </div>
      </header>
      {showPipeline && (() => {
        const uniqueEvents = new Set(rows.map((r) => r.event)).size;
        const langCount = new Set(rows.map((r) => r.lang)).size;
        const geoVerified = rows.filter((r) => (state.notes[r.d.id]?.country || "").trim()).length;
        const reviewedCount = rows.filter(
          (r) => (state.notes[r.d.id]?.stage || "Collected") !== "Collected",
        ).length;
        const steps = [
          {
            num: "1",
            title: "Collect",
            tab: "Watchlists",
            metric: `${state.docs.length} inbox + ${signals.length} pool`,
            desc: "Pull articles from Crossref, OpenAlex, or GitHub (or use the pooled signals).",
          },
          {
            num: "2",
            title: "Deduplicate & Detect",
            tab: "Search",
            metric: `${uniqueEvents} events · ${langCount} langs`,
            desc: "Group duplicate items into events, auto-detect language, and tag 8 concepts.",
          },
          {
            num: "3",
            title: "Map & Explore",
            tab: "Global atlas",
            metric: `${geoVerified} country-tagged`,
            desc: "Inspect language hubs, verified countries, concept links, and diffusion dates.",
          },
          {
            num: "4",
            title: "Review & Verify",
            tab: "Search",
            metric: `${reviewedCount} reviewed`,
            desc: "Open a result in Search to set its stage, country, institution, and evidence role.",
          },
          {
            num: "5",
            title: "Export & Link",
            tab: "Parameter evidence",
            metric: `${claims.length} claims`,
            desc: "Save a digest snapshot, export JSON, or review links to model parameters.",
          },
        ];
        return (
          <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-teal-900">
                Global Signal Intelligence Pipeline (click any step to jump there)
              </span>
            </div>
            <div className="grid gap-2 md:grid-cols-5">
              {steps.map((s) => (
                <button
                  key={s.num}
                  type="button"
                  onClick={() => open(s.tab)}
                  className={`flex flex-col items-start gap-1 rounded-lg !border p-2.5 text-left transition-colors ${
                    tab === s.tab
                      ? "!border-teal-600 !bg-white shadow-sm"
                      : "!border-slate-200 !bg-white/80 hover:!bg-white"
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="rounded bg-[#102a43] px-1.5 py-0.5 font-mono text-[10px] font-bold text-teal-300">
                      {s.num}
                    </span>
                    <span className="font-mono text-[10px] font-semibold text-teal-800">
                      {s.metric}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-[#102a43]">{s.title}</div>
                  <div className="text-[10.5px] leading-snug text-slate-600">{s.desc}</div>
                </button>
              ))}
            </div>
          </div>
        );
      })()}
      <div className="flex flex-wrap gap-2">
        {[
          "Search",
          "Watchlists",
          "Radar",
          "Global atlas",
          "Emerging topics",
          "Hypotheses",
          "Parameter evidence",
          "Benchmark",
          "Replay",
        ].map((t) => (
          <button
            key={t}
            className={tab === t ? "bg-teal-100 font-bold" : ""}
            onClick={() => open(t)}
          >
            {t}
          </button>
        ))}
        <button
          onClick={() => {
            void writeDiscoveryDigest(scope, {
              date: new Date().toISOString(),
              query: q,
              metrics,
              top: top.map((r) => [
                r.d.title,
                r.lang,
                r.priority,
                r.d.confidence_score,
                state.notes[r.d.id]?.stage || "Collected",
              ]),
              pairs: [...pairs].sort((a, b) => b[1] - a[1]).slice(0, 6),
              watch: state.watch.map((w) => [
                w.source,
                w.query,
                w.hours || "Manual",
              ]),
              log: state.log.slice(0, 4),
            }).then((backend) => {
              if (backend === "memory") {
                status("Storage unavailable");
              } else {
                status("Saved for Signal Intelligence Digest and Deep Dive");
              }
            });
          }}
        >
          Save digest snapshot
        </button>
        <button onClick={() => void download()}>Export JSON</button>
        <button type="button" onClick={() => importRef.current?.click()}>
          Import JSON
        </button>
        <input
          ref={importRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => void handleImport(e.target.files?.[0])}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="flex-1"
          placeholder="“AI safety” OR interpretability NOT marketing"
          value={q}
          onChange={(e) => {
            search(e.target.value);
            score({});
          }}
        />
        <select value={lang} onChange={(e) => filter(e.target.value)}>
          <option value="">All languages</option>
          {[...new Set([...languages, ...rows.map((r) => r.lang)])].map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <select value={phase} onChange={(e) => stage(e.target.value)}>
          <option value="">All stages</option>
          {stages.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={group}
            onChange={() => toggle(!group)}
          />{" "}
          Group events
        </label>
      </div>
      <p className="text-xs">
        Use straight quotes, AND, OR, NOT, parentheses, source:github,
        domain:ai_capability, after:2026-01-01 or confidence:&gt;0.65. Language
        estimates are editable. Discovery scores are experimental.
      </p>
      {expanded(q).length > 1 && (
        <div className="flex flex-wrap gap-1">
          {expanded(q).map((t) => (
            <button
              key={t}
              onClick={() => {
                search(t);
                score({});
              }}
            >
              {t}
            </button>
          ))}
        </div>
      )}
      {msg && (
        <p role="status" className="rounded bg-teal-50 p-2">
          {msg}
        </p>
      )}
      {tab === "Watchlists" && (
        <div className="space-y-3">
          <h3>External collection</h3>
          <p>
            Only the query above is sent to the selected provider. Choose an
            alias to collect in another language. Results stay in this browser
            for review. Scheduled searches run while this workspace is open.
          </p>
          <div className="flex flex-wrap gap-2">
            <select value={source} onChange={(e) => pick(e.target.value)}>
              {["Crossref", "OpenAlex", "GitHub"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <label>
              Page{" "}
              <input
                className="w-16"
                type="number"
                min="1"
                max="50"
                value={page}
                onChange={(e) => paginate(+e.target.value)}
              />
            </label>
            <select value={hours} onChange={(e) => schedule(+e.target.value)}>
              <option value="0">Manual</option>
              <option value="6">Every six hours</option>
              <option value="24">Daily</option>
            </select>
            <button disabled={!q.trim()} onClick={() => collect(watch)}>
              Collect 20
            </button>
            <button
              disabled={!q.trim()}
              onClick={() => set((s) => ({ ...s, watch: [...s.watch, watch] }))}
            >
              Save watchlist
            </button>
          </div>
          {state.watch.map((w, i) => (
            <div key={i}>
              {w.query} · {w.source} · page {w.page} ·{" "}
              {w.hours ? w.hours + " h" : "manual"}{" "}
              <button onClick={() => collect(w)}>Run</button>
              <button
                onClick={() =>
                  set((s) => ({ ...s, watch: s.watch.filter((v) => v !== w) }))
                }
              >
                Remove
              </button>
            </div>
          ))}
          <h3>Collection manifest</h3>
          <p>
            Newest successful collection ·{" "}
            {state.log[0]?.split(" · ").slice(0, 3).join(" · ") || "None"}
          </p>
          {state.log.map((t) => (
            <p className="break-all text-xs" key={t}>
              {t}
            </p>
          ))}
        </div>
      )}
      {tab === "Radar" && (
        <>
          <h3>Novelty → · Relevance proxy ↑ · Radius shows confidence</h3>
          <svg viewBox="0 0 600 245" className="w-full rounded-lg bg-slate-900">
            <path d="M300 0V245M0 122H600" stroke="#64748b" />
            {result.map((r) => (
              <circle
                key={r.d.id}
                cx={18 + r.novelty * 560}
                cy={225 - r.impact * 205}
                r={4 + 8 * r.d.confidence_score}
                fill={r === current ? "#ffcd65" : "#5eead4"}
                opacity=".8"
                onClick={() => select(r.d.id)}
              >
                <title>{r.d.title}</title>
              </circle>
            ))}
          </svg>
        </>
      )}
      {tab === "Global atlas" && (
        <GlobalAtlas
          rows={filteredUngrouped}
          notes={state.notes}
          onSelectLanguage={(code) => {
            filter(code);
            open("Search");
          }}
          onJumpToTab={(t) => open(t)}
        />
      )}
      {tab === "Emerging topics" && (
        <div>
          <h3>Attention over six 30-day windows</h3>
          <p>
            Distinct matching events as a share of collected events. Changes in
            coverage affect this measure.
          </p>
          {trend.map((t) => (
            <p key={t.end}>
              {t.end} · {t.n}/{t.all} ·{" "}
              {t.all ? ((100 * t.n) / t.all).toFixed(1) + "%" : "No coverage"}{" "}
              <progress value={t.n} max={t.all || 1} />
            </p>
          ))}
        </div>
      )}
      {tab === "Emerging topics" && (
        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <h3>Residual vocabulary · review candidates</h3>
            {counts(terms)}
          </div>
          <div>
            <h3>Concept convergence · co-occurrences</h3>
            {counts(pairs)}
          </div>
        </div>
      )}
      {tab === "Replay" && (
        <div>
          <label>
            Collection cutoff{" "}
            <input
              type="date"
              value={date}
              onChange={(e) => {
                cut(e.target.value);
                score({});
              }}
            />
          </label>
          <button onClick={() => cut("")}>Clear</button>
          <p>
            Applies across views. Current labels and event links remain in use.
            This is retrospective exploration only.
          </p>
          <p>
            Resolved {metrics.reviewed} · Confirmed {metrics.confirmed} ·
            Recall@50 among reviewed positives{" "}
            {metrics.recall?.toFixed(2) ?? "unavailable"} · Brier{" "}
            {metrics.brier?.toFixed(3) ?? "unavailable"}. <br />
            Top ten · {judged.length} resolved · {critical.length} confirmed ·{" "}
            {judged.length === 10
              ? "Precision " + critical.length * 10 + "%"
              : "Insufficient judgments for precision@10"}
          </p>
        </div>
      )}
      {tab === "Benchmark" && (
        <section className="space-y-3 rounded-lg border p-4">
          <h3>Multilingual discovery benchmark</h3>
          <p>Enter a topic query above. Quote multiword concepts. Export all {rows.length} documents through the selected cutoff, including nonmatches. The packet omits predictions and reviewer notes.</p>
          <p>Review the exported text before sharing. Assign each event to one split, collect two independent relevance judgments, then adjudicate the final language, relevance and concept paths.</p>
          <button disabled={!benchmarkQuerySupported(q) || !rows.length || hydratedScope !== scope} className="disabled:opacity-50" onClick={() => {
            const packet = reviewPacket(rows,q);
            const link = document.createElement("a");
            link.href = URL.createObjectURL(new Blob([JSON.stringify(packet,null,2)], {type:"application/json"}));
            link.download = "oasios-review-packet.json";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href),5000);
          }}>Export unlabeled packet</button>
          {q.trim() && !benchmarkQuerySupported(q) && <p role="alert">Use a query of up to 512 characters without domain, date or confidence filters. The review packet excludes these fields.</p>}
          <DiscoveryScoring key={scope} />
          <details><summary className="cursor-pointer">Scoring and concept paths</summary>
            <p>Score completed labels in the project directory. Reserve heldout data for the final evaluation.</p>
            <code className="block break-all">npm run benchmark:discovery -- labels.json development</code>
            {packs.map(([path]) => <code className="block break-all" key={path}>{path}</code>)}
          </details>
        </section>
      )}
      {tab === "Parameter evidence" && hydratedScope === scope && (
        <ReviewLedger docs={docs} notes={state.notes} links={state.links} inspect={key => {
          search(""); filter(""); cut(""); stage(""); toggle(false); score({}); select(key); open("Search");
        }} />
      )}
      {tab === "Hypotheses" && (
        <div>
          <input
            className="w-full"
            placeholder="Research hypothesis"
            value={hyp}
            onChange={(e) => hypothesis(e.target.value)}
          />
          {["Supports", "Contradicts", "Ambiguous"].map((k) => (
            <p key={k}>
              {k} ·{" "}
              {
                rows.filter(
                  (r) =>
                    hyp &&
                    state.notes[r.d.id]?.hypothesis === hyp &&
                    state.notes[r.d.id]?.direction === k,
                ).length
              }
            </p>
          ))}
        </div>
      )}
      {tab === "Search" && (
        <details>
          <summary>Optional local semantic retrieval</summary>
          <input value={embed} onChange={(e) => setEmbed(e.target.value)} />
          <button disabled={!q} onClick={() => run(semantic)}>
            Embed corpus with Ollama
          </button>
          <p>
            Uses local server models. Semantic matches above 0.4 can expand
            lexical results.
          </p>
        </details>
      )}
      {doc ? (
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="max-h-[680px] space-y-2 overflow-auto lg:col-span-2">
            {result.map((r) => (
              <button
                className={
                  "w-full text-left " + (r === current ? "bg-teal-50" : "")
                }
                key={r.d.id}
                onClick={() => select(r.d.id)}
              >
                <small>
                  {r.lang} · {r.d.source_name} · Priority {r.priority} ·{" "}
                  {scores[r.d.id] != null
                    ? "Cosine " + scores[r.d.id].toFixed(2)
                    : "BM25 " + r.bm.toFixed(1)}
                </small>
                <br />
                {r.d.title}
              </button>
            ))}
          </div>
          <article className="min-w-0 space-y-3 break-words lg:col-span-3">
            <h3>{doc.title}</h3>
            <p>
              {doc.source_name} · Published {doc.publication_date || "unknown"}{" "}
              · Confidence {doc.confidence_score}
            </p>
            {doc.source_url && /^https?:\/\//.test(doc.source_url) && (
              <a
                target="_blank"
                rel="noreferrer"
                className="underline"
                href={doc.source_url}
              >
                Original source
              </a>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              <p className="max-h-64 overflow-auto">{doc.content}</p>
              <p className="max-h-64 overflow-auto bg-slate-50 p-2">
                {note.translation || "Translation unavailable"}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                aria-label="Translation model"
                value={model}
                onChange={(e) => setModel(e.target.value)}
              />
              <select
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              >
                {languages.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
              <button
                onClick={() =>
                  run(async () => {
                    const t = (doc.title + "\n" + doc.content).slice(0, 6000);
                    const out: string = await api({
                      task: "translate",
                      model,
                      target,
                      texts: [t],
                    });
                    const numbers = (s: string) =>
                      s
                        .match(/\d+(?:\.\d+)?%?/g)
                        ?.sort()
                        .join();
                    annotate(
                      "translation",
                      model +
                        " · " +
                        target +
                        " · " +
                        (numbers(t) !== numbers(out)
                          ? "Check changed quantities"
                          : "Verify translation") +
                        "\n" +
                        out,
                    );
                  })
                }
              >
                Translate locally
              </button>
            </div>
            <p>
              Novelty {current.novelty.toFixed(2)} · Emergence{" "}
              {current.emergence.toFixed(2)} · Acceleration{" "}
              {current.acceleration.toFixed(2)} · Reach{" "}
              {current.reach.toFixed(2)} · Persistence{" "}
              {current.persistence.toFixed(2)} · Relevance {current.impact}
            </p>
            {neighbors[doc.id] && (
              <aside className="rounded bg-amber-50 p-3">
                Possible cross-language duplicate ·{" "}
                {rows.find((r) => r.d.id === neighbors[doc.id])?.d.title}
                <button
                  onClick={() => {
                    const other = rows.find(
                      (r) => r.d.id === neighbors[doc.id],
                    );
                    if (other)
                      set((s) => ({
                        ...s,
                        links: { ...s.links, [doc.id]: other.event },
                      }));
                  }}
                >
                  Confirm shared event
                </button>
              </aside>
            )}
            <p>
              Matched concepts ·{" "}
              {current.topics
                .map((i) => packs[i][1].split("|")[0])
                .join(", ") || "No dictionary match"}
            </p>
            <h3>Event diffusion · {eventRows.length} documents</h3>
            <p>
              Distinct analyst-verified groups ·{" "}
              {
                new Set(
                  eventRows
                    .map(
                      (r) => state.notes[r.d.id]?.["independent source group"],
                    )
                    .filter(Boolean),
                ).size
              }
            </p>
            {eventRows.map((r) => (
              <p key={r.d.id}>
                {r.lang} · {r.date.slice(0, 10)} ·{" "}
                {Math.floor(
                  (Date.parse(r.date) - Date.parse(eventRows[0].date)) / day,
                ) || 0}{" "}
                days · {r.d.source_name}
              </p>
            ))}
            <p className="break-all">Event key · {current.event}</p>
            <input
              className="w-full"
              value={state.links[doc.id] || ""}
              placeholder="Shared event key for translated duplicates"
              onChange={(e) =>
                set((s) => ({
                  ...s,
                  links: { ...s.links, [doc.id]: e.target.value },
                }))
              }
            />
            <label>
              Review stage{" "}
              <select
                value={note.stage || "Collected"}
                onChange={(e) => {
                  annotate("stage", e.target.value);
                  annotate(
                    "history",
                    (note.history || "") +
                      " " +
                      new Date().toISOString() +
                      " " +
                      e.target.value,
                  );
                }}
              >
                {stages.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            {[
              "language",
              "probability",
              "impact direction",
              "plausible range",
              "horizon",
              "research confidence",
              "candidate concept",
              "institution",
              "country",
              "independent source group",
              "hypothesis",
              "alternative explanation",
              "falsification criteria",
              "next review",
              "rationale",
            ].map((k) => (
              <label className="block" key={k}>
                {k}
                <input
                  className="block w-full"
                  value={note[k] ?? (k === "language" ? current.lang : "")}
                  onChange={(e) => annotate(k, e.target.value)}
                />
              </label>
            ))}
            {["Supports", "Contradicts", "Ambiguous"].map((k) => (
              <button
                key={k}
                className={note.direction === k ? "bg-teal-100" : ""}
                onClick={() => {
                  if (hyp) annotate("hypothesis", hyp);
                  annotate("direction", k);
                }}
              >
                {k}
              </button>
            ))}
            <p>{note.history}</p>
            <button
              onClick={() =>
                run(async () => {
                  const data = await api({
                    task: "interpret",
                    model,
                    texts: [(doc.title + "\n" + doc.content).slice(0, 6000)],
                  });
                  annotate(
                    "interpretation",
                    model + " · " + JSON.stringify(data, null, 2),
                  );
                })
              }
            >
              Suggest interpretation locally
            </button>
            {note.interpretation && (
              <pre className="whitespace-pre-wrap text-xs">
                Unverified model suggestion · {note.interpretation}
              </pre>
            )}
            {hydratedScope === scope && <ReviewEditor key={JSON.stringify([scope,doc.id])}
              claims={claims} raw={note[reviewKey]} suggested={packs[current.topics[0]]?.[0]}
              hypothesis={note.hypothesis || hyp} save={review => {
                annotate(reviewKey, JSON.stringify([...reviews(note[reviewKey]),review]));
                status("Assessment recorded in Parameter evidence");
              }}/>}
            <h3>Test signal impact</h3>
            {current.topics.length
              ? current.topics.map((i) => (
                  <button
                    key={i}
                    onClick={() => {
                      sessionStorage.setItem(
                        "signal-test",
                        JSON.stringify({
                          path: packs[i][0],
                          id: doc.id,
                          title: doc.title,
                        }),
                      );
                      go("controlled", "mode=manual&signal=1");
                    }}
                  >
                    {getParameterLabel(packs[i][0])} →
                  </button>
                ))
              : "No mapped concepts. Review as a new topic."}
          </article>
        </div>
      ) : (
        <p>No matching observations.</p>
      )}
    </section>
  );
}
