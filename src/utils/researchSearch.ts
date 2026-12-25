import { destinations, routeHref } from "./workflow.ts";
import type { ExperimentSummary, ScenarioItem, SignalItem } from "../types.ts";

export type SearchResultKind = "view" | "experiment" | "scenario" | "signal";

export interface ResearchSearchItem {
  id: string;
  kind: SearchResultKind;
  kindLabel: string;
  title: string;
  subtitle: string;
  href: string;
  viewKey: string;
  score: number;
}

export interface SearchCorpus {
  experiments: ExperimentSummary[];
  scenarios: ScenarioItem[];
  signals: SignalItem[];
}

export const SEARCH_KIND_LABELS: Record<SearchResultKind, string> = {
  view: "View",
  experiment: "Experiment",
  scenario: "Scenario",
  signal: "Signal",
};

function matchScore(query: string, primary: string, secondary: string, id: string): number {
  const p = primary.toLowerCase();
  const s = secondary.toLowerCase();
  const ident = id.toLowerCase();
  if (!query) return 1;
  if (ident === query || p === query) return 100;
  if (ident.startsWith(query) || p.startsWith(query)) return 80;
  if (p.includes(query)) return 60;
  if (ident.includes(query)) return 55;
  if (s.includes(query)) return 30;
  return 0;
}

/**
 * Searches destinations (20 views), experiments, scenarios, and signals by title/ID.
 * Intentionally excludes private notes, queries, and raw source body text.
 */
export function runResearchSearch(
  rawQuery: string,
  corpus: SearchCorpus,
  kindFilter: SearchResultKind | "all" = "all",
  limit = 40,
): ResearchSearchItem[] {
  const query = rawQuery.trim().toLowerCase();
  const results: ResearchSearchItem[] = [];

  if (kindFilter === "all" || kindFilter === "view") {
    for (const d of destinations) {
      const score = matchScore(query, d.label, d.workspace, d.key);
      if (score > 0) {
        results.push({
          id: `view:${d.key}`,
          kind: "view",
          kindLabel: SEARCH_KIND_LABELS.view,
          title: d.label,
          subtitle: d.workspace,
          href: routeHref(d.key),
          viewKey: d.key,
          score: query ? score + 5 : score,
        });
      }
    }
  }

  // Only include record matches when searching (or when explicitly filtered to a record type)
  const includeRecords = query.length > 0 || kindFilter !== "all";

  if (includeRecords && (kindFilter === "all" || kindFilter === "experiment")) {
    for (const exp of corpus.experiments) {
      const score = matchScore(query, exp.name, exp.generation_method, exp.id);
      if (score > 0) {
        const blocked = exp.diagnostic_gate?.publication_state === "blocked";
        results.push({
          id: `experiment:${exp.id}`,
          kind: "experiment",
          kindLabel: SEARCH_KIND_LABELS.experiment,
          title: exp.name,
          subtitle: `${exp.generation_method.replaceAll("_", " ")}${blocked ? " · blocked" : ""} · ${exp.id.slice(0, 8)}`,
          href: routeHref(
            blocked ? "gate-collisions" : "scenarios",
            `experiment=${encodeURIComponent(exp.id)}`,
          ),
          viewKey: blocked ? "gate-collisions" : "scenarios",
          score,
        });
      }
    }
  }

  if (includeRecords && (kindFilter === "all" || kindFilter === "scenario")) {
    for (const sc of corpus.scenarios) {
      const score = matchScore(query, sc.title, `${sc.generation_method} ${sc.status}`, sc.id);
      if (score > 0) {
        results.push({
          id: `scenario:${sc.id}`,
          kind: "scenario",
          kindLabel: SEARCH_KIND_LABELS.scenario,
          title: sc.title,
          subtitle: `${sc.generation_method.replaceAll("_", " ")} · ${sc.status} · ${sc.id.slice(0, 8)}`,
          href: routeHref("scenarios", `scenario=${encodeURIComponent(sc.id)}`),
          viewKey: "scenarios",
          score,
        });
      }
    }
  }

  if (includeRecords && (kindFilter === "all" || kindFilter === "signal")) {
    for (const sig of corpus.signals) {
      const score = matchScore(query, sig.title, `${sig.source_name} ${sig.classification}`, sig.id);
      if (score > 0) {
        results.push({
          id: `signal:${sig.id}`,
          kind: "signal",
          kindLabel: SEARCH_KIND_LABELS.signal,
          title: sig.title,
          subtitle: `${sig.source_name} · ${sig.classification.replaceAll("_", " ")} · ${sig.id.slice(0, 8)}`,
          href: routeHref("signals"),
          viewKey: "signals",
          score,
        });
      }
    }
  }

  return results
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const order: Record<SearchResultKind, number> = {
        view: 0,
        experiment: 1,
        scenario: 2,
        signal: 3,
      };
      if (order[a.kind] !== order[b.kind]) return order[a.kind] - order[b.kind];
      return a.title.localeCompare(b.title);
    })
    .slice(0, limit);
}
