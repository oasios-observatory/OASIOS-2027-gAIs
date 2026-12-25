import { useState } from "react";
import { languages, packs } from "../utils/discovery";
import { getParameterLabel } from "../utils/parameterLabels";

const chapters = [
  [
    "First investigation",
    "Start in Discover → Global Signal Intelligence. The top 5-step pipeline banner tracks live counts across Collect & Search, Radar & Trends, Global Atlas, Review & Hypotheses, and Stress-test & Digest—click any step to jump directly to that tab.",
    'Try "data center" OR semiconductor. Leave Group events selected to merge syndicated records. Choose a result, open the original source, and record in Rationale whether it describes an observed change, a planned investment, or a prediction.',
    "Open Radar to compare priority against other candidates, then inspect Global atlas to view the offline world map, Language ↔ Concept graph, and cross-language event diffusion. Record shared sources before treating a second article as corroboration, and save a digest snapshot when ready to report.",
  ],
  [
    "Search and ranking",
    'Use straight quotes for phrases and uppercase operators. Parentheses group alternatives. Adjacent terms require both matches. Try ("AI safety" OR interpretability) NOT marketing.',
    "Add source:github to search publisher names, domain:ai_capability to match a classification, after:2025-01-01 for publications on or after that date, or confidence:>0.65 for a strict lower bound. Combine them with AND. Clear any Replay cutoff before searching the full archive.",
    "BM25 ranks lexical matches by term frequency, rarity and document length. A translated alias can match even when the original words have a low BM25 score. With embeddings enabled, cosine similarity ranks first, then BM25 and discovery priority. Scores from different queries are not directly comparable.",
  ],
  [
    "Multilingual search and translation",
    "A mapped phrase expands to aliases in the dictionary below. For example, search for AI safety to find 人工智能安全. Select a displayed alias to put its wording into the query before collecting from a provider. A provider receives the selected wording only.",
    "Language detection uses provider metadata, scripts, dictionary hints and common words. The code und means undetermined. Correct the Language field when a title mixes scripts. Enter Country and Institution only from verified evidence. Publication language alone cannot establish either.",
    "Translate locally keeps the original text visible. Check numbers, units, dates, negation and words such as might or expected. A quantity warning means the detected numbers differ. Matching numbers do not guarantee a faithful translation.",
  ],
  [
    "Watchlists and collection",
    "Enter a simple query, open Watchlists and choose Crossref, OpenAlex or GitHub. Collect 20 requests up to 20 documents. Pages 1–50 allow manual backfill. Local Boolean and metadata filters may have different meanings on remote services.",
    "Save a manual, six-hour or daily watchlist. Run it immediately for a baseline. Each scheduled run checks the selected page while the workspace is open. Sleeping tabs can delay collection. Repeated URLs are skipped, so updated content at an existing URL may need manual checking.",
    "The manifest retains the latest 200 successful collections. Compare inspected and new counts. Zero new documents can indicate duplicates. An HTTP 429 means the provider limited requests. Wait before retrying. For OpenAlex, configure OPENALEX_API_KEY in the server .env and restart the server. Never put credentials in a search query.",
  ],
  [
    "Radar and priority",
    "Horizontal position shows vocabulary novelty. Vertical position shows existing relevance as a proxy for impact. Circle radius represents confidence. Select a circle to inspect its document. A high priority is a reason to investigate, not an event probability.",
    "Priority is the rounded weighted sum below, multiplied by 100. Components use earlier event observations in collection order. For a document with several mapped topics, rarity, momentum and persistence each take their strongest topic. Missing topics contribute zero to those terms.",
    "Worked example — novelty 0.8, emergence 0.5, acceleration 0.4, reach 0.67, relevance 0.9 and persistence 0.5 yield 64.55, rounded to 65. Confidence remains separate. Early records and newly introduced languages can have artificially high novelty.",
  ],
  [
    "Global atlas and event review",
    "The Global Atlas renders an offline world-atlas vector map with three layer toggles (Both, Language hubs, Verified countries). Dashed amber markers show configured language hubs (regional centroids reflecting publication language only), while solid teal fills highlight analyst-verified countries entered in review notes. Country alias normalization matches common variants, and any unmatched country labels are surfaced separately.",
    "Below the map, the Language ↔ Concept bipartite network graph links active languages to the eight mapped ontology concepts, and the coverage & blind-spots table highlights configured languages with zero collected documents so missing geographies remain visible.",
    "Example — a paper, translated press release, and news story all quote the same experiment. Give them the same event key and independence group. Cross-language diffusion computes from ungrouped filtered documents (so keeping Group events enabled in the inbox does not collapse multi-language links) using the earliest collection timestamp as day zero; a later English hit measures monitoring lag rather than origin.",
  ],
  [
    "Emerging topics and convergence",
    "Inspect the six 30-day windows. Each share divides distinct matching events by distinct collected events in that window. No coverage means there is no denominator. A jump from 5 of 100 to 15 of 500 raises the raw count while the share falls from 5% to 3%.",
    "Residual vocabulary surfaces recurring terms in documents outside the mapped topics. Record a candidate concept after checking examples. Convergence counts concept pairs in the current results. Group events before comparing counts. Co-occurrence alone cannot establish a mechanism or causal link.",
  ],
  [
    "Hypotheses and review stages",
    "Write a testable claim with an outcome and deadline. For example, by year end, two independent teams will reproduce a reported efficiency improvement. Enter the same hypothesis text for related records. Mark each Supports, Contradicts or Ambiguous.",
    "Record an alternative explanation, falsification criteria, a review date and rationale. Review independence groups before interpreting counts. The hypothesis view counts matching records, which may include translations.",
    "Move from Collected to Candidate, Weak signal or Emerging as evidence develops. Use Dormant for a paused investigation and Rejected for irrelevant material. Reserve Confirmed and Disconfirmed for resolved claims. Stage changes are timestamped.",
  ],
  [
    "Replay and forecast evaluation",
    "Replay restricts records by collection date, falling back to creation date. Undated records drop out when a cutoff is active. Clear the date to return to the full archive. Current annotations, event links and vocabulary are still used, so replay can include hindsight.",
    "Before resolution, enter Probability as a decimal from 0 to 1. Precision@10 requires ten resolved top results. Recall@50 uses all confirmed results in the filtered set as its denominator. It cannot measure events the collection process missed.",
    "Brier score averages squared differences between probability and outcome for scored, resolved records. A forecast of 0.8 contributes 0.04 if confirmed and 0.64 if disconfirmed. Lower is better. Export a dated copy before outcomes are known because probabilities remain editable.",
  ],
  [
    "Test signal impact in Controlled Lab",
    "Choose a suggested input under Test signal impact. The link opens Manual mode with the signal reference. Check the current editor values and seed. They define baseline A. Enter a different proposed value for B and approve the comparison.",
    "Both runs lock parameters, disable automatic repair and use the same seed. Compare alignment lag, peak flashpoint risk and horizon. If validation rejects an input, inspect its cross-field conflicts. A zero change can occur when the selected field does not affect these model outputs.",
    "Explore sensitivity in Ladder varies the selected field. Check the ladder base separately. Use Paired Diff for saved scenarios. The latest signal comparison can appear in the stress-test report and Deep Dive. These experiments are counterfactual and excluded from pooled evidence.",
  ],
  [
    "Local models and troubleshooting",
    "Keyword search works without a model. Optional requests send text to Ollama on the application server at 127.0.0.1 port 11434. On a remote deployment this can move text off your device. Check permissions before processing confidential documents.",
    "Run ollama list on the server. Choose an installed translation model or install one such as Gemma3:4b. For semantic retrieval, install a compatible embedding model with ollama pull bge-m3 and enter its name in Search. Generation and embedding support differ.",
    "Embeddings use up to 1,800 characters per document. Similarity above 0.4 can expand a simple query. Cross-language matches above 0.90 are review suggestions. Verify identity before merging. Translation and interpretation use up to 6,000 characters. A verbatim excerpt verifies the quotation only.",
  ],
  [
    "Reports, export and storage",
    "Select Save digest snapshot after checking the active query and filters. In Publish → Reports choose Signal Intelligence Digest or Deep Dive and download the PDF. The snapshot includes priority candidates, convergence and watchlists. Save again after changes.",
    "Export JSON in Discovery to preserve your browser research state and filtered results (oasios-discovery-backup-v1). To back up or transfer source verification status overrides, use Evidence → Source Governance → Export JSON / Import JSON (oasios-source-governance-backup-v1, supporting Merge or Replace previews).",
    "Review data, translations, watchlists and snapshots use local browser storage (IndexedDB) scoped by account and storage mode, outside standard database transfer and cloud sync. If results disappear, verify the browser profile, account, storage mode, language, review stage and Replay date before concluding a signal is absent.",
  ],
];
const weights = [
  ["Novelty", "25%", "Share of distinct terms unseen in earlier events."],
  [
    "Emergence",
    "20%",
    "One divided by one plus prior event count for a concept.",
  ],
  [
    "Acceleration",
    "15%",
    "Recent 30-day count minus preceding 30-day count, divided by their sum plus one. Negative values become zero.",
  ],
  [
    "Reach",
    "15%",
    "Distinct mapped parameter groups divided by three, capped at one.",
  ],
  [
    "Impact proxy",
    "15%",
    "Existing relevance score. This can undervalue unfamiliar terminology.",
  ],
  [
    "Persistence",
    "10%",
    "Distinct earlier seven-day buckets divided by four, capped at one.",
  ],
];
export const guideKeywords = [
  ...chapters.flat(),
  ...weights.flat(),
  ...packs.flat(),
].map((t) => t.toLowerCase());
export function IntelligenceGuide() {
  const [term, setTerm] = useState("");
  const q = term.trim().toLowerCase();
  const visible = chapters.filter(([title, ...body]) =>
    [
      title,
      ...body,
      ...(title.startsWith("Radar") ? weights.flat() : []),
      ...(title.startsWith("Multilingual") ? packs.flat() : []),
    ]
      .join(" ")
      .toLowerCase()
      .includes(q),
  );
  return (
    <article
      id="signal-manual"
      className="min-w-0 scroll-mt-40 space-y-4 text-sm leading-6 text-slate-700"
    >
      <header className="rounded-xl bg-[#102a43] p-6 text-white">
        <p className="text-xs font-semibold uppercase tracking-widest text-teal-300">
          Research manual · 12 chapters · OASIOS 0.9.4
        </p>
        <h2 className="mt-2 text-2xl font-semibold">
          Global Signal Intelligence
        </h2>
        <p className="mt-2 text-slate-200">
          Follow a multilingual search from first observation to a documented
          scenario experiment.
        </p>
        <a
          className="mt-4 inline-block rounded-lg bg-teal-200 px-4 py-2 font-semibold text-slate-950"
          href="#/inspect/discovery"
        >
          Open signal workspace →
        </a>
      </header>
      <nav
        aria-label="Manual contents"
        className="rounded-xl border border-slate-200 bg-white p-4"
      >
        <input
          className="mb-3 w-full rounded border border-slate-300 p-2"
          type="search"
          aria-label="Search the signal manual"
          placeholder="Find a topic, formula or example"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <div className="grid gap-2 sm:grid-cols-2">
          {visible.map((c) => (
            <button
              className="text-left text-teal-800 hover:underline"
              key={c[0]}
              onClick={() =>
                document
                  .getElementById("chapter-" + chapters.indexOf(c))
                  ?.focus()
              }
            >
              {chapters.indexOf(c) + 1}. {c[0]}
            </button>
          ))}
        </div>
        {!visible.length && (
          <button onClick={() => setTerm("")}>
            No matches. Show all chapters
          </button>
        )}
      </nav>
      {visible.map((c) => {
        const i = chapters.indexOf(c);
        return (
          <section
            className="scroll-mt-44 space-y-3 rounded-xl border border-slate-200 bg-white p-5"
            key={c[0]}
            id={"chapter-" + i}
            tabIndex={-1}
          >
            <h3 className="text-lg font-semibold text-slate-900">
              {i + 1}. {c[0]}
            </h3>
            {c.slice(1).map((t) => (
              <p key={t}>{t}</p>
            ))}
            {i === 2 && (
              <details>
                <summary className="cursor-pointer font-semibold text-teal-800">
                  Explore {languages.length} languages and {packs.length} mapped
                  concepts
                </summary>
                {packs.map(([path, ...labels]) => (
                  <details key={path} className="mt-2 rounded bg-slate-50 p-3">
                    <summary className="cursor-pointer">
                      {getParameterLabel(path)}
                    </summary>
                    {labels.map((v, n) => (
                      <p key={languages[n]}>
                        <b>{languages[n]}</b> ·{" "}
                        <bdi>{v.replaceAll("|", " · ")}</bdi>
                      </p>
                    ))}
                  </details>
                ))}
              </details>
            )}
            {i === 4 && (
              <dl>
                {weights.map(([name, w, text]) => (
                  <div className="border-t py-2" key={name}>
                    <dt className="font-semibold">
                      {name} · {w}
                    </dt>
                    <dd>{text}</dd>
                  </div>
                ))}
              </dl>
            )}
            <button
              className="text-xs font-semibold text-teal-800"
              onClick={() =>
                document.getElementById("signal-manual")?.scrollIntoView()
              }
            >
              Back to contents ↑
            </button>
          </section>
        );
      })}
    </article>
  );
}
