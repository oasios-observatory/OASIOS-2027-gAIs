import { useMemo, useState } from "react";
import { ExternalLink, Filter, RotateCcw } from "lucide-react";
import type { ScenarioItem, SignalItem } from "../types";
import {
  buildProvenanceGraph,
  type ProvenanceEdge,
  type ProvenanceLinkKind,
  type ProvenanceNode,
  type ProvenancePolarity,
} from "../utils/provenanceGraph";

interface Props {
  scenarios: ScenarioItem[];
  signals: SignalItem[];
  initialScenarioId?: string | null;
  initialExperimentId?: string | null;
  onOpenScenario: (scenarioId: string) => void;
}

type Selection =
  | { kind: "node"; node: ProvenanceNode }
  | { kind: "edge"; edge: ProvenanceEdge }
  | null;

const EDGE_COLOR = (direction: ProvenanceEdge["direction"], kind: ProvenanceEdge["kind"]) => {
  if (kind === "scenario_link") return "#64748b";
  if (direction === "positive") return "#047857";
  if (direction === "negative") return "#be123c";
  return "#0f766e";
};

export function ProvenanceMapPanel({
  scenarios,
  signals,
  initialScenarioId = null,
  initialExperimentId = null,
  onOpenScenario,
}: Props) {
  const [experimentId, setExperimentId] = useState<string>(initialExperimentId ?? "");
  const [scenarioId, setScenarioId] = useState<string>(initialScenarioId ?? "");
  const [classification, setClassification] = useState<string>("all");
  const [polarity, setPolarity] = useState<ProvenancePolarity>("all");
  const [linkKind, setLinkKind] = useState<ProvenanceLinkKind>("all");
  const [maxSignals, setMaxSignals] = useState<number>(24);
  const [selection, setSelection] = useState<Selection>(null);

  const graph = useMemo(
    () =>
      buildProvenanceGraph(scenarios, signals, {
        experimentId: experimentId || null,
        scenarioId: scenarioId || null,
        classification,
        polarity,
        linkKind,
        maxSignals,
        maxScenarios: scenarioId ? 1 : 8,
      }),
    [scenarios, signals, experimentId, scenarioId, classification, polarity, linkKind, maxSignals]
  );

  // Deterministic 3-column SVG layout (Signals -> Parameters -> Scenarios)
  const layout = useMemo(() => {
    const svgWidth = 960;
    const nodeW = 240;
    const nodeH = 44;
    const rowGap = 12;
    const padTop = 44;
    const padBottom = 24;

    const colX = {
      signal: 24,
      parameter: 360,
      scenario: 696,
    };

    const maxRows = Math.max(
      graph.signals.length,
      graph.parameters.length,
      graph.scenarios.length,
      1
    );
    const svgHeight = Math.max(240, padTop + maxRows * (nodeH + rowGap) + padBottom);

    const placeColumn = <T extends { id: string }>(items: T[], x: number) => {
      const totalH = items.length * nodeH + Math.max(0, items.length - 1) * rowGap;
      const available = svgHeight - padTop - padBottom;
      const startY = padTop + Math.max(0, (available - totalH) / 2);
      return items.map((item, idx) => ({
        item,
        x,
        y: startY + idx * (nodeH + rowGap),
        cy: startY + idx * (nodeH + rowGap) + nodeH / 2,
      }));
    };

    const sigPos = placeColumn(graph.signals, colX.signal);
    const paramPos = placeColumn(graph.parameters, colX.parameter);
    const scPos = placeColumn(graph.scenarios, colX.scenario);

    const anchorMap = new Map<string, { leftX: number; rightX: number; cy: number }>();
    for (const p of sigPos) {
      anchorMap.set(p.item.id, { leftX: p.x, rightX: p.x + nodeW, cy: p.cy });
    }
    for (const p of paramPos) {
      anchorMap.set(p.item.id, { leftX: p.x, rightX: p.x + nodeW, cy: p.cy });
    }
    for (const p of scPos) {
      anchorMap.set(p.item.id, { leftX: p.x, rightX: p.x + nodeW, cy: p.cy });
    }

    return { svgWidth, svgHeight, nodeW, nodeH, colX, sigPos, paramPos, scPos, anchorMap };
  }, [graph]);

  const highlightedIds = useMemo(() => {
    const ids = new Set<string>();
    if (!selection) return ids;
    if (selection.kind === "node") {
      ids.add(selection.node.id);
      for (const e of graph.edges) {
        if (e.fromId === selection.node.id || e.toId === selection.node.id) {
          ids.add(e.id);
          ids.add(e.fromId);
          ids.add(e.toId);
        }
      }
    } else {
      ids.add(selection.edge.id);
      ids.add(selection.edge.fromId);
      ids.add(selection.edge.toId);
    }
    return ids;
  }, [selection, graph.edges]);

  const hasFilters =
    Boolean(experimentId) ||
    Boolean(scenarioId) ||
    classification !== "all" ||
    polarity !== "all" ||
    linkKind !== "all" ||
    maxSignals !== 24;

  function resetFilters() {
    setExperimentId("");
    setScenarioId("");
    setClassification("all");
    setPolarity("all");
    setLinkKind("all");
    setMaxSignals(24);
    setSelection(null);
  }

  return (
    <section
      aria-label="Signal to scenario provenance map"
      className="space-y-4 rounded-lg border border-slate-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Signal → Parameter → Scenario Provenance Map
          </h2>
          <p className="mt-1 max-w-3xl text-xs text-slate-600">
            Read-only lineage from <strong>recorded</strong> links only —{" "}
            <span className="font-medium text-teal-800">solid lines</span> show SHA-256-verifiable{" "}
            <span className="font-mono">parameter_trace</span> contributions;{" "}
            <span className="font-medium text-slate-700">dashed lines</span> show recorded{" "}
            <span className="font-mono">linked_signals</span> without a parameter trace. No
            embedding-similarity or inferred causal edges are drawn.
          </p>
        </div>
        {hasFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Filters
          </button>
        )}
      </div>

      {/* Mandatory filter bar */}
      <div className="grid grid-cols-1 gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="text-[11px] font-medium text-slate-700">
          <span className="mb-1 flex items-center gap-1">
            <Filter className="h-3 w-3" /> Scenario focus
          </span>
          <select
            aria-label="Focus single scenario neighborhood"
            value={scenarioId}
            onChange={(e) => {
              setScenarioId(e.target.value);
              setSelection(null);
            }}
            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
          >
            <option value="">All evidence scenarios</option>
            {graph.filterOptions.scenarios.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.title.slice(0, 44)} {sc.hasTrace ? "(traced)" : "(linked)"}
              </option>
            ))}
          </select>
        </label>

        <label className="text-[11px] font-medium text-slate-700">
          <span className="mb-1 block">Experiment</span>
          <select
            aria-label="Filter provenance by experiment"
            value={experimentId}
            onChange={(e) => {
              setExperimentId(e.target.value);
              setSelection(null);
            }}
            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
          >
            <option value="">All experiments</option>
            {graph.filterOptions.experiments.map((id) => (
              <option key={id} value={id}>
                {id.slice(0, 22)}
              </option>
            ))}
          </select>
        </label>

        <label className="text-[11px] font-medium text-slate-700">
          <span className="mb-1 block">Classification</span>
          <select
            aria-label="Filter provenance by classification"
            value={classification}
            onChange={(e) => {
              setClassification(e.target.value);
              setSelection(null);
            }}
            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
          >
            <option value="all">All domains</option>
            {graph.filterOptions.classifications.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>
        </label>

        <label className="text-[11px] font-medium text-slate-700">
          <span className="mb-1 block">Polarity</span>
          <select
            aria-label="Filter provenance by polarity"
            value={polarity}
            onChange={(e) => {
              setPolarity(e.target.value as ProvenancePolarity);
              setSelection(null);
            }}
            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
          >
            <option value="all">All polarities</option>
            <option value="positive">positive (+)</option>
            <option value="negative">negative (−)</option>
            <option value="neutral">neutral (0)</option>
          </select>
        </label>

        <label className="text-[11px] font-medium text-slate-700">
          <span className="mb-1 block">Link type</span>
          <select
            aria-label="Filter provenance by link type"
            value={linkKind}
            onChange={(e) => {
              setLinkKind(e.target.value as ProvenanceLinkKind);
              setSelection(null);
            }}
            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
          >
            <option value="all">All recorded links</option>
            <option value="parameter_trace">Hard trace only</option>
            <option value="scenario_link">Direct links only</option>
          </select>
        </label>

        <label className="text-[11px] font-medium text-slate-700">
          <span className="mb-1 block">Signal cap (top-k)</span>
          <select
            aria-label="Limit displayed signals"
            value={String(maxSignals)}
            onChange={(e) => setMaxSignals(Number(e.target.value))}
            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
          >
            <option value="12">Top 12 signals</option>
            <option value="24">Top 24 signals</option>
            <option value="40">Top 40 signals</option>
          </select>
        </label>
      </div>

      {/* Compact legend & scope stats */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            Showing <strong>{graph.stats.displayedSignals}</strong> signal
            {graph.stats.displayedSignals === 1 ? "" : "s"}
            {graph.stats.truncatedSignals > 0
              ? ` (capped; +${graph.stats.truncatedSignals} omitted)`
              : ""}
            , <strong>{graph.stats.displayedParameters}</strong> parameter
            {graph.stats.displayedParameters === 1 ? "" : "s"},{" "}
            <strong>{graph.stats.displayedScenarios}</strong> scenario
            {graph.stats.displayedScenarios === 1 ? "" : "s"}
            {graph.stats.truncatedScenarios > 0
              ? ` (+${graph.stats.truncatedScenarios} omitted)`
              : ""}
          </span>
          {graph.stats.missingSignalCount > 0 && (
            <span className="font-medium text-amber-800">
              {graph.stats.missingSignalCount} archived/missing from active store
            </span>
          )}
          {graph.stats.illustrativeSignalCount > 0 && (
            <span className="font-medium text-amber-800">
              {graph.stats.illustrativeSignalCount} illustrative seed signal
              {graph.stats.illustrativeSignalCount === 1 ? "" : "s"}
            </span>
          )}
          {graph.stats.sharedClusters.length > 0 && (
            <span className="text-slate-700">
              {graph.stats.sharedClusters.length} shared dedup cluster
              {graph.stats.sharedClusters.length === 1 ? "" : "s"}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-4 bg-emerald-700" /> trace +
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-4 bg-rose-700" /> trace −
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-slate-500" />{" "}
            direct link
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm border border-dotted border-amber-700 bg-amber-50" />{" "}
            missing signal
          </span>
        </div>
      </div>

      {graph.scenarios.length === 0 ? (
        <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">
          No evidence-based scenarios match the current filters. Run an Evidence-Based experiment or
          clear filters to inspect recorded signal links.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Interactive SVG Bipartite Lineage Diagram */}
          <div className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50/60 xl:col-span-8">
            <svg
              role="img"
              aria-label={`Provenance lineage diagram showing ${graph.stats.displayedSignals} signals, ${graph.stats.displayedParameters} parameters, and ${graph.stats.displayedScenarios} scenarios connected by ${graph.stats.displayedEdges} recorded edges.`}
              viewBox={`0 0 ${layout.svgWidth} ${layout.svgHeight}`}
              className="w-full min-w-[720px]"
            >
              <text
                x={layout.colX.signal}
                y={24}
                className="fill-slate-600 text-[11px] font-semibold uppercase tracking-wide"
              >
                Signals ({graph.signals.length})
              </text>
              <text
                x={layout.colX.parameter}
                y={24}
                className="fill-slate-600 text-[11px] font-semibold uppercase tracking-wide"
              >
                Traced Parameters ({graph.parameters.length})
              </text>
              <text
                x={layout.colX.scenario}
                y={24}
                className="fill-slate-600 text-[11px] font-semibold uppercase tracking-wide"
              >
                Scenarios ({graph.scenarios.length})
              </text>

              {/* Edges */}
              {graph.edges.map((edge) => {
                const from = layout.anchorMap.get(edge.fromId);
                const to = layout.anchorMap.get(edge.toId);
                if (!from || !to) return null;
                const x1 = from.rightX;
                const y1 = from.cy;
                const x2 = to.leftX;
                const y2 = to.cy;
                const mx = (x1 + x2) / 2;
                const active = !selection || highlightedIds.has(edge.id);
                const selected = selection?.kind === "edge" && selection.edge.id === edge.id;
                const stroke = EDGE_COLOR(edge.direction, edge.kind);
                return (
                  <path
                    key={edge.id}
                    d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={selected ? 2.8 : active ? 1.6 : 1}
                    strokeOpacity={active ? (selected ? 1 : 0.72) : 0.14}
                    strokeDasharray={edge.kind === "scenario_link" ? "5 4" : undefined}
                    tabIndex={0}
                    role="button"
                    aria-label={`Edge: ${edge.label}${edge.parameterPath ? ` on ${edge.parameterPath}` : ""}`}
                    className="cursor-pointer focus:outline-none"
                    onClick={() => setSelection({ kind: "edge", edge })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelection({ kind: "edge", edge });
                      }
                    }}
                  >
                    <title>
                      {edge.kind === "trace_contribution"
                        ? `Hard trace: ${edge.parameterPath} (${edge.label})`
                        : edge.kind === "trace_parameter"
                        ? `Applied parameter shift: ${edge.parameterPath} (${edge.label})`
                        : `Recorded link: ${edge.label}`}
                    </title>
                  </path>
                );
              })}

              {/* Signal Nodes */}
              {layout.sigPos.map(({ item, x, y }) => {
                const active = !selection || highlightedIds.has(item.id);
                const selected = selection?.kind === "node" && selection.node.id === item.id;
                const stroke = selected
                  ? "#0f766e"
                  : item.missingFromStore
                  ? "#b45309"
                  : "#94a3b8";
                return (
                  <g
                    key={item.id}
                    transform={`translate(${x}, ${y})`}
                    tabIndex={0}
                    role="button"
                    aria-pressed={selected}
                    aria-label={`Signal ${item.label}, source ${item.sourceName}, polarity ${item.polarity}${item.missingFromStore ? ", missing from active store" : ""}`}
                    className="cursor-pointer focus:outline-none"
                    opacity={active ? 1 : 0.3}
                    onClick={() => setSelection({ kind: "node", node: item })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelection({ kind: "node", node: item });
                      }
                    }}
                  >
                    <rect
                      width={layout.nodeW}
                      height={layout.nodeH}
                      rx={6}
                      fill={item.missingFromStore ? "#fffbeb" : "#ffffff"}
                      stroke={stroke}
                      strokeWidth={selected ? 2.2 : 1.2}
                      strokeDasharray={item.missingFromStore ? "3 2" : undefined}
                    />
                    <text
                      x={10}
                      y={17}
                      className="fill-slate-900 text-[11px] font-medium"
                    >
                      {item.label}
                    </text>
                    <text x={10} y={33} className="fill-slate-500 text-[10px]">
                      {item.sourceName} · {item.polarity}
                      {item.missingFromStore
                        ? " · missing"
                        : item.isIllustrative
                        ? " · illustrative"
                        : ""}
                    </text>
                  </g>
                );
              })}

              {/* Parameter Nodes */}
              {layout.paramPos.map(({ item, x, y }) => {
                const active = !selection || highlightedIds.has(item.id);
                const selected = selection?.kind === "node" && selection.node.id === item.id;
                return (
                  <g
                    key={item.id}
                    transform={`translate(${x}, ${y})`}
                    tabIndex={0}
                    role="button"
                    aria-pressed={selected}
                    aria-label={`Parameter ${item.path}: ${item.prior.toFixed(2)} to ${item.applied.toFixed(2)}`}
                    className="cursor-pointer focus:outline-none"
                    opacity={active ? 1 : 0.3}
                    onClick={() => setSelection({ kind: "node", node: item })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelection({ kind: "node", node: item });
                      }
                    }}
                  >
                    <rect
                      width={layout.nodeW}
                      height={layout.nodeH}
                      rx={6}
                      fill="#f0fdfa"
                      stroke={selected ? "#0f766e" : "#5eead4"}
                      strokeWidth={selected ? 2.2 : 1.2}
                    />
                    <text
                      x={10}
                      y={17}
                      className="fill-slate-900 font-mono text-[10px] font-semibold"
                    >
                      {item.label}
                    </text>
                    <text x={10} y={33} className="fill-teal-800 font-mono text-[10px]">
                      {item.prior.toFixed(2)} → {item.applied.toFixed(2)} ({item.contributionCount})
                    </text>
                  </g>
                );
              })}

              {/* Scenario Nodes */}
              {layout.scPos.map(({ item, x, y }) => {
                const active = !selection || highlightedIds.has(item.id);
                const selected = selection?.kind === "node" && selection.node.id === item.id;
                return (
                  <g
                    key={item.id}
                    transform={`translate(${x}, ${y})`}
                    tabIndex={0}
                    role="button"
                    aria-pressed={selected}
                    aria-label={`Scenario ${item.label}, status ${item.status}`}
                    className="cursor-pointer focus:outline-none"
                    opacity={active ? 1 : 0.3}
                    onClick={() => setSelection({ kind: "node", node: item })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelection({ kind: "node", node: item });
                      }
                    }}
                  >
                    <rect
                      width={layout.nodeW}
                      height={layout.nodeH}
                      rx={6}
                      fill="#f8fafc"
                      stroke={selected ? "#0f766e" : "#334155"}
                      strokeWidth={selected ? 2.2 : 1.3}
                    />
                    <text
                      x={10}
                      y={17}
                      className="fill-slate-900 text-[11px] font-semibold"
                    >
                      {item.label}
                    </text>
                    <text x={10} y={33} className="fill-slate-600 text-[10px]">
                      {item.hasParameterTrace ? "traced" : "linked only"} · {item.status}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Raw Provenance Inspector */}
          <aside
            aria-label="Selected provenance record details"
            className="rounded-md border border-slate-200 bg-white p-4 xl:col-span-4"
          >
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Provenance Inspector
            </h3>
            {!selection ? (
              <p className="mt-2 text-xs text-slate-500">
                Select any signal, parameter, scenario, or edge in the diagram (or row in the table
                below) to inspect the raw recorded evidence payload.
              </p>
            ) : selection.kind === "node" && selection.node.kind === "signal" ? (
              <dl className="mt-3 space-y-2 text-xs">
                <div>
                  <dt className="font-medium text-slate-500">Signal</dt>
                  <dd className="font-semibold text-slate-900">{selection.node.label}</dd>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <dt className="font-medium text-slate-500">Source</dt>
                    <dd className="text-slate-800">{selection.node.sourceName}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Polarity</dt>
                    <dd className="text-slate-800">{selection.node.polarity}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Domain</dt>
                    <dd className="font-mono text-[11px] text-slate-800">
                      {selection.node.classification}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Published</dt>
                    <dd className="text-slate-800">{selection.node.publicationDate ?? "n/a"}</dd>
                  </div>
                </div>
                {selection.node.independenceGroup && (
                  <div>
                    <dt className="font-medium text-slate-500">Independence Group</dt>
                    <dd className="font-mono text-[11px] text-slate-800">
                      {selection.node.independenceGroup}
                    </dd>
                  </div>
                )}
                {selection.node.eventClusterId && (
                  <div>
                    <dt className="font-medium text-slate-500">Dedup Cluster ID</dt>
                    <dd className="font-mono text-[11px] text-slate-800">
                      {selection.node.eventClusterId}
                    </dd>
                  </div>
                )}
                {selection.node.missingFromStore && (
                  <p className="rounded border border-amber-200 bg-amber-50 p-2 text-amber-900">
                    This signal ID is referenced in recorded provenance but is not present in the
                    currently loaded signal store.
                  </p>
                )}
                {selection.node.isIllustrative && (
                  <p className="rounded border border-amber-200 bg-amber-50 p-2 text-amber-900">
                    Marked <strong>illustrative_seed</strong> — retained for lineage history and
                    excluded from default evidence selection until verified against a live source.
                  </p>
                )}
                {selection.node.directionStatus === "auto_unverified" && (
                  <p className="rounded border border-slate-200 bg-slate-50 p-2 text-slate-700">
                    Signal direction is heuristic (<strong>auto_unverified</strong>) pending human
                    confirmation.
                  </p>
                )}
                {selection.node.excerpt && (
                  <div>
                    <dt className="font-medium text-slate-500">Recorded Excerpt</dt>
                    <dd className="mt-0.5 text-slate-700">{selection.node.excerpt}</dd>
                  </div>
                )}
                {selection.node.sourceUrl && (
                  <div>
                    <a
                      href={selection.node.sourceUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline"
                    >
                      Open original source <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </dl>
            ) : selection.kind === "node" && selection.node.kind === "parameter" ? (
              <dl className="mt-3 space-y-2 text-xs">
                <div>
                  <dt className="font-medium text-slate-500">Parameter Path</dt>
                  <dd className="font-mono font-semibold text-slate-900">{selection.node.path}</dd>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono">
                  <div>
                    <dt className="font-sans font-medium text-slate-500">Prior</dt>
                    <dd className="text-slate-900">{selection.node.prior.toFixed(4)}</dd>
                  </div>
                  <div>
                    <dt className="font-sans font-medium text-slate-500">Applied</dt>
                    <dd className="text-teal-800 font-semibold">
                      {selection.node.applied.toFixed(4)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-sans font-medium text-slate-500">Positive mass</dt>
                    <dd className="text-emerald-800">{selection.node.positiveMass.toFixed(3)}</dd>
                  </div>
                  <div>
                    <dt className="font-sans font-medium text-slate-500">Negative mass</dt>
                    <dd className="text-rose-800">{selection.node.negativeMass.toFixed(3)}</dd>
                  </div>
                </div>
                <div>
                  <dt className="font-medium text-slate-500">Disagreement</dt>
                  <dd className="font-mono text-slate-800">
                    {selection.node.disagreement != null
                      ? selection.node.disagreement.toFixed(3)
                      : "n/a"}
                  </dd>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenScenario(selection.node.kind === "parameter" ? selection.node.scenarioId : "")}
                  className="mt-2 rounded bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                >
                  Open Scenario Detail
                </button>
              </dl>
            ) : selection.kind === "node" && selection.node.kind === "scenario" ? (
              <dl className="mt-3 space-y-2 text-xs">
                <div>
                  <dt className="font-medium text-slate-500">Scenario</dt>
                  <dd className="font-semibold text-slate-900">{selection.node.label}</dd>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <dt className="font-medium text-slate-500">Method</dt>
                    <dd className="text-slate-800">{selection.node.generationMethod}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Status</dt>
                    <dd className="text-slate-800">{selection.node.status}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Parameter trace</dt>
                    <dd className="text-slate-800">
                      {selection.node.hasParameterTrace ? "Recorded" : "Unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Linked signals</dt>
                    <dd className="text-slate-800">{selection.node.linkedSignalCount}</dd>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenScenario(selection.node.kind === "scenario" ? selection.node.scenarioId : "")}
                    className="rounded bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                  >
                    Open Scenario Detail
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setScenarioId(
                        selection.node.kind === "scenario" ? selection.node.scenarioId : ""
                      )
                    }
                    className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Focus Neighborhood
                  </button>
                </div>
              </dl>
            ) : selection.kind === "edge" ? (
              <dl className="mt-3 space-y-2 text-xs">
                <div>
                  <dt className="font-medium text-slate-500">Link Type</dt>
                  <dd className="font-mono font-semibold text-slate-900">{selection.edge.kind}</dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-500">Recorded Summary</dt>
                  <dd className="text-slate-800">{selection.edge.label}</dd>
                </div>
                {selection.edge.parameterPath && (
                  <div>
                    <dt className="font-medium text-slate-500">Parameter</dt>
                    <dd className="font-mono text-[11px] text-slate-800">
                      {selection.edge.parameterPath}
                    </dd>
                  </div>
                )}
                {selection.edge.independenceGroup && (
                  <div>
                    <dt className="font-medium text-slate-500">Independence Group</dt>
                    <dd className="font-mono text-[11px] text-slate-800">
                      {selection.edge.independenceGroup}
                    </dd>
                  </div>
                )}
                {selection.edge.rationale && (
                  <div>
                    <dt className="font-medium text-slate-500">Rationale</dt>
                    <dd className="text-slate-700">{selection.edge.rationale}</dd>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onOpenScenario(selection.edge.scenarioId)}
                  className="mt-2 rounded bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                >
                  Open Scenario Detail
                </button>
              </dl>
            ) : null}
          </aside>
        </div>
      )}

      {/* Accessible tabular twin of all displayed recorded edges */}
      {graph.edges.length > 0 && (
        <div className="overflow-x-auto rounded-md border border-slate-200">
          <table className="w-full min-w-[680px] text-left text-xs">
            <caption className="sr-only">
              Recorded signal, parameter, and scenario provenance edges matching the active filters
            </caption>
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Link Kind</th>
                <th className="px-3 py-2 font-semibold">Signal ID</th>
                <th className="px-3 py-2 font-semibold">Parameter Path</th>
                <th className="px-3 py-2 font-semibold">Scenario ID</th>
                <th className="px-3 py-2 font-semibold">Direction / Value</th>
                <th className="px-3 py-2 font-semibold">Rationale</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {graph.edges.map((edge) => {
                const selected = selection?.kind === "edge" && selection.edge.id === edge.id;
                return (
                  <tr
                    key={edge.id}
                    tabIndex={0}
                    className={`cursor-pointer hover:bg-slate-50 ${
                      selected ? "bg-teal-50/70" : "bg-white"
                    }`}
                    onClick={() => setSelection({ kind: "edge", edge })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelection({ kind: "edge", edge });
                      }
                    }}
                  >
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-700">{edge.kind}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                      {edge.signalId ? edge.signalId.slice(0, 14) : "—"}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                      {edge.parameterPath ?? "—"}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                      {edge.scenarioId.slice(0, 14)}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-800">{edge.label}</td>
                    <td className="max-w-xs truncate px-3 py-2 text-slate-600">
                      {edge.rationale ?? "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
export default ProvenanceMapPanel;
