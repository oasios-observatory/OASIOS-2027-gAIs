import type { ParameterTrace } from "../../server/evidenceTrace.ts";
import type { ScenarioItem, SignalItem } from "../types.ts";

export type ProvenanceLinkKind = "all" | "parameter_trace" | "scenario_link";
export type ProvenancePolarity = "all" | "positive" | "negative" | "neutral";

export interface ProvenanceGraphFilters {
  experimentId?: string | null;
  scenarioId?: string | null;
  classification?: string;
  polarity?: ProvenancePolarity;
  linkKind?: ProvenanceLinkKind;
  maxScenarios?: number;
  maxSignals?: number;
}

export interface ProvenanceSignalNode {
  kind: "signal";
  id: string;
  signalId: string;
  label: string;
  sourceName: string;
  independenceGroup: string | null;
  classification: string;
  publicationDate: string | null;
  polarity: "positive" | "negative" | "neutral";
  relevanceScore: number | null;
  sourceUrl: string | null;
  excerpt: string | null;
  eventClusterId: string | null;
  missingFromStore: boolean;
  isIllustrative: boolean;
  directionStatus: "human_confirmed" | "auto_unverified" | null;
  degree: number;
}

export interface ProvenanceParameterNode {
  kind: "parameter";
  id: string;
  path: string;
  label: string;
  scenarioId: string;
  prior: number;
  applied: number;
  positiveMass: number;
  negativeMass: number;
  disagreement: number | null;
  contributionCount: number;
}

export interface ProvenanceScenarioNode {
  kind: "scenario";
  id: string;
  scenarioId: string;
  label: string;
  experimentId: string;
  generationMethod: string;
  status: string;
  hasParameterTrace: boolean;
  linkedSignalCount: number;
  tracedParameterCount: number;
}

export type ProvenanceNode =
  | ProvenanceSignalNode
  | ProvenanceParameterNode
  | ProvenanceScenarioNode;

export interface ProvenanceEdge {
  id: string;
  kind: "trace_contribution" | "trace_parameter" | "scenario_link";
  fromId: string;
  toId: string;
  scenarioId: string;
  signalId: string | null;
  parameterPath: string | null;
  direction: "positive" | "negative" | "neutral" | null;
  weight: number | null;
  label: string;
  rationale: string | null;
  independenceGroup: string | null;
}

export interface ProvenanceGraphStats {
  totalCandidateScenarios: number;
  displayedScenarios: number;
  truncatedScenarios: number;
  totalCandidateSignals: number;
  displayedSignals: number;
  truncatedSignals: number;
  displayedParameters: number;
  displayedEdges: number;
  tracedScenarioCount: number;
  untracedScenarioCount: number;
  missingSignalCount: number;
  illustrativeSignalCount: number;
  sharedClusters: Array<{ clusterId: string; signalIds: string[] }>;
}

export interface ProvenanceGraphResult {
  signals: ProvenanceSignalNode[];
  parameters: ProvenanceParameterNode[];
  scenarios: ProvenanceScenarioNode[];
  edges: ProvenanceEdge[];
  stats: ProvenanceGraphStats;
  filterOptions: {
    experiments: string[];
    classifications: string[];
    scenarios: Array<{ id: string; title: string; hasTrace: boolean; method: string }>;
  };
}

function shortenLabel(text: string, maxLen = 40): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trim()}…`;
}

function inferSignalPolarity(
  sig: SignalItem | undefined,
  fallbackDirection: "positive" | "negative" | "neutral" | null
): "positive" | "negative" | "neutral" {
  if (sig?.direction_profile?.overall_polarity) {
    return sig.direction_profile.overall_polarity;
  }
  return fallbackDirection ?? "neutral";
}

function getScenarioTraces(scenario: ScenarioItem): ParameterTrace[] {
  const raw = scenario.assembled_data?.provenance?.parameter_trace;
  return Array.isArray(raw) ? raw : [];
}

/**
 * Builds a strictly factual, provenance-first 3-column lineage graph:
 *   Signal  -->  Parameter (from recorded parameter_trace)  -->  Scenario
 *   Signal  -->  Scenario  (from recorded linked_signals when no trace exists)
 *
 * No inferred embeddings, soft heuristic couplings, or unrecorded causal edges
 * are invented. Missing/archived signal IDs are surfaced explicitly as stubs.
 */
export function buildProvenanceGraph(
  allScenarios: readonly ScenarioItem[],
  allSignals: readonly SignalItem[],
  filters: ProvenanceGraphFilters = {}
): ProvenanceGraphResult {
  const maxScenarios = Math.max(1, Math.min(24, Math.trunc(filters.maxScenarios ?? 8)));
  const maxSignals = Math.max(1, Math.min(60, Math.trunc(filters.maxSignals ?? 24)));
  const linkKind: ProvenanceLinkKind = filters.linkKind ?? "all";
  const polarityFilter: ProvenancePolarity = filters.polarity ?? "all";
  const classFilter = (filters.classification ?? "").trim();
  const expFilter = (filters.experimentId ?? "").trim();
  const focusScenarioId = (filters.scenarioId ?? "").trim();

  const signalById = new Map<string, SignalItem>();
  for (const sig of allSignals) {
    signalById.set(sig.id, sig);
  }

  // Gather filter dropdown options from scenarios that carry ANY recorded evidence link or trace
  const evidenceCapable = allScenarios.filter((sc) => {
    const traces = getScenarioTraces(sc);
    const linked = sc.linked_signals ?? [];
    return traces.length > 0 || linked.length > 0 || sc.generation_method === "evidence_based";
  });

  const experiments = [
    ...new Set(evidenceCapable.map((sc) => sc.experiment_id).filter(Boolean)),
  ].sort();

  const classSet = new Set<string>();
  for (const sc of evidenceCapable) {
    for (const ls of sc.linked_signals ?? []) {
      if (ls.classification) classSet.add(ls.classification);
    }
    for (const tr of getScenarioTraces(sc)) {
      for (const c of tr.contributions ?? []) {
        const cls = signalById.get(c.signal_id)?.classification;
        if (cls) classSet.add(cls);
      }
    }
  }
  const classifications = [...classSet].sort();

  const scenarioOptions = evidenceCapable.map((sc) => ({
    id: sc.id,
    title: sc.title,
    hasTrace: getScenarioTraces(sc).length > 0,
    method: sc.generation_method,
  }));

  // Apply scenario-level filters
  const candidateScenarios = evidenceCapable.filter((sc) => {
    if (focusScenarioId && sc.id !== focusScenarioId) return false;
    if (expFilter && sc.experiment_id !== expFilter) return false;
    return true;
  });

  const selectedScenarios = candidateScenarios.slice(0, maxScenarios);
  const truncatedScenarios = Math.max(0, candidateScenarios.length - selectedScenarios.length);

  const signalNodeMap = new Map<string, ProvenanceSignalNode>();
  const parameterNodeMap = new Map<string, ProvenanceParameterNode>();
  const scenarioNodes: ProvenanceScenarioNode[] = [];
  const rawEdges: ProvenanceEdge[] = [];
  const signalWeightTotals = new Map<string, number>();

  const ensureSignalNode = (
    signalId: string,
    fallback: {
      title?: string;
      source?: string;
      classification?: string;
      independenceGroup?: string | null;
      direction?: "positive" | "negative" | "neutral" | null;
      relevance?: number | null;
    }
  ): ProvenanceSignalNode | null => {
    const sig = signalById.get(signalId);
    const cls = sig?.classification || fallback.classification || "unclassified";
    const pol = inferSignalPolarity(sig, fallback.direction ?? null);

    if (classFilter && classFilter !== "all" && cls !== classFilter) return null;
    if (polarityFilter !== "all" && pol !== polarityFilter) return null;

    let node = signalNodeMap.get(signalId);
    if (!node) {
      node = {
        kind: "signal",
        id: `sig:${signalId}`,
        signalId,
        label: shortenLabel(sig?.title || fallback.title || signalId, 40),
        sourceName: sig?.source_name || fallback.source || "unknown",
        independenceGroup: fallback.independenceGroup ?? null,
        classification: cls,
        publicationDate: sig?.publication_date ?? null,
        polarity: pol,
        relevanceScore: sig?.relevance_score ?? fallback.relevance ?? null,
        sourceUrl: sig?.source_url ?? null,
        excerpt: sig?.content ? shortenLabel(sig.content, 280) : null,
        eventClusterId: sig?.event_cluster_id ?? null,
        missingFromStore: !sig,
        isIllustrative: sig?.data_origin === "illustrative_seed",
        directionStatus: sig?.direction_status ?? null,
        degree: 0,
      };
      signalNodeMap.set(signalId, node);
    } else if (!node.independenceGroup && fallback.independenceGroup) {
      node.independenceGroup = fallback.independenceGroup;
    }
    return node;
  };

  let tracedScenarioCount = 0;
  let untracedScenarioCount = 0;

  for (const sc of selectedScenarios) {
    const traces = getScenarioTraces(sc);
    const linked = sc.linked_signals ?? [];
    const hasTrace = traces.length > 0;
    if (hasTrace) tracedScenarioCount += 1;
    else untracedScenarioCount += 1;

    const scNodeId = `sc:${sc.id}`;
    const tracedSignalIdsForScenario = new Set<string>();
    let scParamCount = 0;

    if (linkKind === "all" || linkKind === "parameter_trace") {
      for (const tr of traces) {
        const paramId = `param:${sc.id}:${tr.path}`;
        const matchingContribs = [];
        for (const c of tr.contributions ?? []) {
          const dir = c.direction ?? "neutral";
          const sigObj = signalById.get(c.signal_id);
          const effectivePol = inferSignalPolarity(sigObj, dir);
          const effectiveCls = sigObj?.classification || "unclassified";
          if (classFilter && classFilter !== "all" && effectiveCls !== classFilter) {
            continue;
          }
          if (polarityFilter !== "all" && effectivePol !== polarityFilter) {
            continue;
          }
          const sigNode = ensureSignalNode(c.signal_id, {
            title: c.title,
            source: c.source,
            independenceGroup: c.independence_group,
            direction: dir,
          });
          if (!sigNode) continue;
          tracedSignalIdsForScenario.add(c.signal_id);
          matchingContribs.push({ c, sigNode });
        }

        if (matchingContribs.length === 0) continue;

        scParamCount += 1;
        parameterNodeMap.set(paramId, {
          kind: "parameter",
          id: paramId,
          path: tr.path,
          label: shortenLabel(tr.path.replace(/\./g, " › "), 34),
          scenarioId: sc.id,
          prior: tr.prior,
          applied: tr.applied,
          positiveMass: tr.positive_mass,
          negativeMass: tr.negative_mass,
          disagreement: tr.disagreement,
          contributionCount: matchingContribs.length,
        });

        for (const { c, sigNode } of matchingContribs) {
          signalWeightTotals.set(
            c.signal_id,
            (signalWeightTotals.get(c.signal_id) ?? 0) + Math.abs(c.weight)
          );
          rawEdges.push({
            id: `tc:${sc.id}:${tr.path}:${c.signal_id}`,
            kind: "trace_contribution",
            fromId: sigNode.id,
            toId: paramId,
            scenarioId: sc.id,
            signalId: c.signal_id,
            parameterPath: tr.path,
            direction: c.direction,
            weight: c.weight,
            label: `${c.direction} · w=${c.weight.toFixed(2)}`,
            rationale: c.rationale || null,
            independenceGroup: c.independence_group || null,
          });
        }

        const delta = tr.applied - tr.prior;
        rawEdges.push({
          id: `tp:${sc.id}:${tr.path}`,
          kind: "trace_parameter",
          fromId: paramId,
          toId: scNodeId,
          scenarioId: sc.id,
          signalId: null,
          parameterPath: tr.path,
          direction: delta > 1e-4 ? "positive" : delta < -1e-4 ? "negative" : "neutral",
          weight: Math.abs(delta),
          label: `${tr.prior.toFixed(2)} → ${tr.applied.toFixed(2)}`,
          rationale: `Recorded parameter trace (${matchingContribs.length} contribution${matchingContribs.length === 1 ? "" : "s"}).`,
          independenceGroup: null,
        });
      }
    }

    if (linkKind === "all" || linkKind === "scenario_link") {
      for (const ls of linked) {
        if (linkKind === "all" && tracedSignalIdsForScenario.has(ls.signal_id)) {
          continue; // Already represented by exact parameter_trace path
        }
        const sigNode = ensureSignalNode(ls.signal_id, {
          title: ls.title,
          classification: ls.classification,
          relevance: ls.relevance_score,
        });
        if (!sigNode) continue;
        signalWeightTotals.set(
          ls.signal_id,
          (signalWeightTotals.get(ls.signal_id) ?? 0) + (ls.influence_weight ?? ls.relevance_score ?? 0.1)
        );
        rawEdges.push({
          id: `sl:${sc.id}:${ls.signal_id}`,
          kind: "scenario_link",
          fromId: sigNode.id,
          toId: scNodeId,
          scenarioId: sc.id,
          signalId: ls.signal_id,
          parameterPath: null,
          direction: sigNode.polarity,
          weight: ls.influence_weight ?? null,
          label:
            ls.influence_weight != null
              ? `linked · w=${ls.influence_weight.toFixed(2)}`
              : "linked (no parameter trace)",
          rationale: ls.relationship_description || null,
          independenceGroup: sigNode.independenceGroup,
        });
      }
    }

    scenarioNodes.push({
      kind: "scenario",
      id: scNodeId,
      scenarioId: sc.id,
      label: shortenLabel(sc.title, 38),
      experimentId: sc.experiment_id,
      generationMethod: sc.generation_method,
      status: sc.status,
      hasParameterTrace: hasTrace,
      linkedSignalCount: linked.length,
      tracedParameterCount: scParamCount,
    });
  }

  // Cap signals deterministically by total weight magnitude, then ID
  const allSignalNodes = [...signalNodeMap.values()].sort((a, b) => {
    const wa = signalWeightTotals.get(a.signalId) ?? 0;
    const wb = signalWeightTotals.get(b.signalId) ?? 0;
    if (Math.abs(wb - wa) > 1e-6) return wb - wa;
    return a.signalId.localeCompare(b.signalId);
  });

  const keptSignals = allSignalNodes.slice(0, maxSignals);
  const keptSignalNodeIds = new Set(keptSignals.map((n) => n.id));
  const truncatedSignals = Math.max(0, allSignalNodes.length - keptSignals.length);

  // Filter edges and prune orphaned parameter nodes
  const stepEdges = rawEdges.filter((e) => {
    if (e.kind === "trace_contribution" || e.kind === "scenario_link") {
      return keptSignalNodeIds.has(e.fromId);
    }
    return true;
  });

  const activeParamIds = new Set(
    stepEdges.filter((e) => e.kind === "trace_contribution").map((e) => e.toId)
  );
  const finalEdges = stepEdges.filter((e) => {
    if (e.kind === "trace_parameter") return activeParamIds.has(e.fromId);
    return true;
  });
  const keptParameters = [...parameterNodeMap.values()]
    .filter((p) => activeParamIds.has(p.id))
    .sort((a, b) => a.path.localeCompare(b.path) || a.scenarioId.localeCompare(b.scenarioId));

  // Update signal degrees
  const degreeMap = new Map<string, number>();
  for (const e of finalEdges) {
    if (e.signalId) {
      degreeMap.set(e.signalId, (degreeMap.get(e.signalId) ?? 0) + 1);
    }
  }
  for (const s of keptSignals) {
    s.degree = degreeMap.get(s.signalId) ?? 0;
  }

  // Real deduplication cluster groups (only when 2+ displayed signals share event_cluster_id)
  const clusterBuckets = new Map<string, string[]>();
  for (const s of keptSignals) {
    if (!s.eventClusterId) continue;
    const list = clusterBuckets.get(s.eventClusterId) ?? [];
    list.push(s.signalId);
    clusterBuckets.set(s.eventClusterId, list);
  }
  const sharedClusters = [...clusterBuckets.entries()]
    .filter(([, ids]) => ids.length >= 2)
    .map(([clusterId, signalIds]) => ({ clusterId, signalIds }))
    .sort((a, b) => b.signalIds.length - a.signalIds.length || a.clusterId.localeCompare(b.clusterId));

  return {
    signals: keptSignals,
    parameters: keptParameters,
    scenarios: scenarioNodes,
    edges: finalEdges,
    stats: {
      totalCandidateScenarios: candidateScenarios.length,
      displayedScenarios: scenarioNodes.length,
      truncatedScenarios,
      totalCandidateSignals: allSignalNodes.length,
      displayedSignals: keptSignals.length,
      truncatedSignals,
      displayedParameters: keptParameters.length,
      displayedEdges: finalEdges.length,
      tracedScenarioCount,
      untracedScenarioCount,
      missingSignalCount: keptSignals.filter((s) => s.missingFromStore).length,
      illustrativeSignalCount: keptSignals.filter((s) => s.isIllustrative).length,
      sharedClusters,
    },
    filterOptions: {
      experiments,
      classifications,
      scenarios: scenarioOptions,
    },
  };
}
