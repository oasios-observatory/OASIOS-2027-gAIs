import { useMemo, useState } from "react";
import {
  ArrowRight,
  Download,
  FileText,
  GitBranch,
  Globe2,
  Layers,
  Lock,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import type { ScenarioItem } from "../types";
import {
  buildOntologyGraph,
  computeParameterCorpusStats,
  computeRegimeTagCounts,
  type OntologyEdgeKind,
  type OntologyInvariantNode,
  type OntologyOutputNode,
  type OntologyParameterNode,
  type OntologyRegimeNode,
  type OntologySelection,
  type ParameterImpactClass,
} from "../utils/ontologyGraph";
import { routeHref } from "../utils/workflow";
import { ObsScrollRegion } from "./ui/ObservatoryPrimitives";
import { EmergenceOntologyV2Panel } from "./EmergenceOntologyV2Panel";

interface OntologyLabTabProps {
  scenarios: ScenarioItem[];
}

type ImpactFilter = "all" | ParameterImpactClass | "invariants";
type ReferenceTab = "parameters" | "invariants" | "regimes";

const IMPACT_STYLE: Record<
  ParameterImpactClass,
  {
    label: string;
    shortLabel: string;
    bg: string;
    border: string;
    text: string;
    svgFill: string;
    svgStroke: string;
    svgText: string;
    dot: string;
  }
> = {
  trajectory: {
    label: "Trajectory curve",
    shortLabel: "Trajectory",
    bg: "bg-teal-50",
    border: "border-teal-200",
    text: "text-teal-800",
    svgFill: "#f0fdfa",
    svgStroke: "#0d9488",
    svgText: "#115e59",
    dot: "#0d9488",
  },
  regime_narrative: {
    label: "Regime & narrative",
    shortLabel: "Regime",
    bg: "bg-amber-50",
    border: "border-amber-200",
    text: "text-amber-800",
    svgFill: "#fffbeb",
    svgStroke: "#d97706",
    svgText: "#92400e",
    dot: "#d97706",
  },
  inert: {
    label: "Inert in curves",
    shortLabel: "Inert",
    bg: "bg-slate-100",
    border: "border-slate-300",
    text: "text-slate-700",
    svgFill: "#f8fafc",
    svgStroke: "#94a3b8",
    svgText: "#475569",
    dot: "#64748b",
  },
};

const EDGE_LAYER_META: Array<{
  kind: OntologyEdgeKind;
  label: string;
  color: string;
  activeClass: string;
}> = [
  {
    kind: "trajectory",
    label: "Trajectory",
    color: "#0d9488",
    activeClass: "bg-teal-600 text-white border-teal-600",
  },
  {
    kind: "regime",
    label: "Regime tags",
    color: "#d97706",
    activeClass: "bg-amber-600 text-white border-amber-600",
  },
  {
    kind: "invariant",
    label: "Invariants",
    color: "#e11d48",
    activeClass: "bg-rose-600 text-white border-rose-600",
  },
  {
    kind: "uq",
    label: "UQ",
    color: "#64748b",
    activeClass: "bg-slate-700 text-white border-slate-700",
  },
  {
    kind: "discovery",
    label: "Discovery",
    color: "#0284c7",
    activeClass: "bg-sky-600 text-white border-sky-600",
  },
];

const OUTPUT_CATEGORY_META: Record<
  OntologyOutputNode["category"],
  { label: string; fill: string; stroke: string; badgeClass: string }
> = {
  numeric: {
    label: "Numeric curve",
    fill: "#f0fdfa",
    stroke: "#0f766e",
    badgeClass: "bg-teal-50 text-teal-800 border-teal-200",
  },
  discrete: {
    label: "Discrete class",
    fill: "#fffbeb",
    stroke: "#b45309",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  narrative: {
    label: "Narrative text",
    fill: "#f8fafc",
    stroke: "#475569",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-300",
  },
  uq: {
    label: "UQ metadata",
    fill: "#f1f5f9",
    stroke: "#64748b",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-300",
  },
};

const SVG_W = 1160;
const SVG_H = 1080;

const PARAM_X = 28;
const PARAM_W = 284;
const PARAM_H = 24;
const PARAM_GAP = 3;
const GROUP_HEADER_H = 16;
const GROUP_BOTTOM_GAP = 8;

const MID_X = 434;
const MID_W = 288;
const INV_START_Y = 58;
const INV_H = 38;
const INV_GAP = 8;
const REG_START_Y = 472;
const REG_H = 44;
const REG_GAP = 10;

const OUT_X = 846;
const OUT_W = 286;
const OUT_START_Y = 98;
const OUT_H = 72;
const OUT_GAP = 36;

function truncateText(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 1)}…`;
}

function bezierPath(x1: number, y1: number, x2: number, y2: number, bendFactor = 0.48): string {
  const dx = Math.max(40, Math.abs(x2 - x1) * bendFactor);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function OntologyLabTab({ scenarios }: OntologyLabTabProps) {
  const graph = useMemo(() => buildOntologyGraph(), []);
  const regimeCounts = useMemo(() => computeRegimeTagCounts(scenarios), [scenarios]);
  const empiricalScenarioCount = useMemo(
    () => scenarios.filter((s) => s.generation_method !== "controlled").length,
    [scenarios],
  );

  const [selection, setSelection] = useState<OntologySelection | null>({
    kind: "parameter",
    id: "alignment_and_control.deception_risk",
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [impactFilter, setImpactFilter] = useState<ImpactFilter>("all");
  const [activeLayers, setActiveLayers] = useState<Record<OntologyEdgeKind, boolean>>({
    trajectory: true,
    regime: true,
    invariant: true,
    uq: false,
    discovery: true,
  });
  const [referenceTab, setReferenceTab] = useState<ReferenceTab>("parameters");
  const [expandAliases, setExpandAliases] = useState(false);

  const paramById = useMemo(
    () => new Map(graph.parameters.map((p) => [p.id, p])),
    [graph.parameters],
  );
  const invById = useMemo(
    () => new Map(graph.invariants.map((i) => [i.id, i])),
    [graph.invariants],
  );
  const regById = useMemo(
    () => new Map(graph.regimes.map((r) => [r.id, r])),
    [graph.regimes],
  );
  const outById = useMemo(
    () => new Map(graph.outputs.map((o) => [o.id, o])),
    [graph.outputs],
  );

  // Precompute deterministic coordinates for all 3 columns
  const layout = useMemo(() => {
    const paramPos = new Map<string, { x: number; y: number; cy: number }>();
    const groupHeaders: Array<{ key: string; label: string; y: number }> = [];
    let cursorY = 44;

    for (const dim of graph.dimensions) {
      groupHeaders.push({
        key: dim.key,
        label: dim.label.toUpperCase(),
        y: cursorY + 11,
      });
      cursorY += GROUP_HEADER_H;
      dim.parameterIds.forEach((pid, idx) => {
        const y = cursorY;
        paramPos.set(pid, { x: PARAM_X, y, cy: y + PARAM_H / 2 });
        cursorY += PARAM_H + (idx < dim.parameterIds.length - 1 ? PARAM_GAP : 0);
      });
      cursorY += GROUP_BOTTOM_GAP;
    }

    const invPos = new Map<string, { x: number; y: number; cy: number }>();
    graph.invariants.forEach((inv, idx) => {
      const y = INV_START_Y + idx * (INV_H + INV_GAP);
      invPos.set(inv.id, { x: MID_X, y, cy: y + INV_H / 2 });
    });

    const regPos = new Map<string, { x: number; y: number; cy: number }>();
    graph.regimes.forEach((reg, idx) => {
      const y = REG_START_Y + idx * (REG_H + REG_GAP);
      regPos.set(reg.id, { x: MID_X, y, cy: y + REG_H / 2 });
    });

    const outPos = new Map<string, { x: number; y: number; cy: number }>();
    graph.outputs.forEach((out, idx) => {
      const y = OUT_START_Y + idx * (OUT_H + OUT_GAP);
      outPos.set(out.id, { x: OUT_X, y, cy: y + OUT_H / 2 });
    });

    return { paramPos, groupHeaders, invPos, regPos, outPos };
  }, [graph]);

  const query = searchQuery.trim().toLowerCase();

  // Compute connected subgraph when a node is selected
  const connected = useMemo(() => {
    const paramIds = new Set<string>();
    const invIds = new Set<string>();
    const regIds = new Set<string>();
    const outIds = new Set<string>();

    if (!selection) return { paramIds, invIds, regIds, outIds };

    if (selection.kind === "parameter") {
      paramIds.add(selection.id);
      if (activeLayers.invariant) {
        for (const inv of graph.invariants) {
          if (inv.sourceParam === selection.id || inv.targetParam === selection.id) {
            invIds.add(inv.id);
            paramIds.add(inv.sourceParam);
            paramIds.add(inv.targetParam);
          }
        }
      }
      if (activeLayers.regime) {
        for (const reg of graph.regimes) {
          if (reg.inputs.includes(selection.id)) regIds.add(reg.id);
        }
      }
      for (const out of graph.outputs) {
        const edgeAllowed =
          out.category === "uq"
            ? activeLayers.uq
            : out.category === "narrative"
              ? activeLayers.regime
              : activeLayers.trajectory;
        if (edgeAllowed && out.inputs.includes(selection.id)) {
          outIds.add(out.id);
        }
      }
    } else if (selection.kind === "invariant") {
      const inv = invById.get(selection.id);
      if (inv) {
        invIds.add(inv.id);
        paramIds.add(inv.sourceParam);
        paramIds.add(inv.targetParam);
      }
    } else if (selection.kind === "regime") {
      const reg = regById.get(selection.id);
      if (reg) {
        regIds.add(reg.id);
        for (const pid of reg.inputs) paramIds.add(pid);
      }
    } else if (selection.kind === "output") {
      const out = outById.get(selection.id);
      if (out) {
        outIds.add(out.id);
        for (const pid of out.inputs) paramIds.add(pid);
      }
    }

    return { paramIds, invIds, regIds, outIds };
  }, [selection, activeLayers, graph, invById, regById, outById]);

  const matchesParamFilter = (p: OntologyParameterNode): boolean => {
    if (query) {
      const haystack = `${p.id} ${p.label} ${p.shortLabel} ${p.sectionLabel} ${p.description} ${p.impactNote}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (impactFilter === "invariants") {
      return graph.invariants.some(
        (inv) => inv.sourceParam === p.id || inv.targetParam === p.id,
      );
    }
    if (impactFilter !== "all" && p.impact !== impactFilter) return false;
    return true;
  };

  const matchesInvariantFilter = (inv: OntologyInvariantNode): boolean => {
    if (query) {
      const haystack = `${inv.code} ${inv.condition} ${inv.repairAction} ${inv.sourceParam} ${inv.targetParam}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (impactFilter !== "all" && impactFilter !== "invariants") return false;
    return true;
  };

  const matchesRegimeFilter = (reg: OntologyRegimeNode): boolean => {
    if (query) {
      const haystack = `${reg.tag} ${reg.group} ${reg.ruleText} ${reg.inputs.join(" ")}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (impactFilter === "trajectory" || impactFilter === "inert" || impactFilter === "invariants") {
      return false;
    }
    return true;
  };

  const matchesOutputFilter = (out: OntologyOutputNode): boolean => {
    if (query) {
      const haystack = `${out.label} ${out.description} ${out.inputs.join(" ")}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (impactFilter === "invariants") return false;
    if (impactFilter === "inert" && out.category !== "uq") return false;
    return true;
  };

  const hasFilter = query.length > 0 || impactFilter !== "all";

  const getNodeOpacity = (
    isConnected: boolean,
    matchesFilter: boolean,
  ): number => {
    if (selection) {
      return isConnected ? 1 : 0.2;
    }
    if (hasFilter) {
      return matchesFilter ? 1 : 0.2;
    }
    return 1;
  };

  const toggleLayer = (kind: OntologyEdgeKind) => {
    setActiveLayers((prev) => ({ ...prev, [kind]: !prev[kind] }));
  };

  const handleSelect = (next: OntologySelection) => {
    setExpandAliases(false);
    setSelection((prev) =>
      prev && prev.kind === next.kind && prev.id === next.id ? null : next,
    );
  };

  const handleExportJson = () => {
    const payload = {
      exported_at: new Date().toISOString(),
      mode: "read_only_snapshot",
      ontology_version: graph.version,
      schema_version: graph.schemaVersion,
      summary: graph.summary,
      dimensions: graph.dimensions,
      parameters: graph.parameters,
      invariants: graph.invariants,
      regime_rules: graph.regimes,
      outputs: graph.outputs,
      edges: graph.edges,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "oasios-ontology-0.9.0-snapshot.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);

  const handleExportPdf = async () => {
    setExportingPdf(true);
    setPdfNotice(null);
    try {
      const { downloadOntologyPdf } = await import("../utils/generateOntologyPdf");
      const result = downloadOntologyPdf({
        graph,
        scenarios,
        selection,
      });
      setPdfNotice(`Saved ${result.filename} (${result.pageCount} pages)`);
    } catch (err) {
      setPdfNotice(
        err instanceof Error ? `PDF export failed: ${err.message}` : "PDF export failed.",
      );
    } finally {
      setExportingPdf(false);
    }
  };

  // Selected entity metadata for the inspector panel
  const selectedParam =
    selection?.kind === "parameter" ? paramById.get(selection.id) ?? null : null;
  const selectedInvariant =
    selection?.kind === "invariant" ? invById.get(selection.id) ?? null : null;
  const selectedRegime =
    selection?.kind === "regime" ? regById.get(selection.id) ?? null : null;
  const selectedOutput =
    selection?.kind === "output" ? outById.get(selection.id) ?? null : null;

  const selectedParamStats = useMemo(
    () =>
      selectedParam ? computeParameterCorpusStats(selectedParam, scenarios) : null,
    [selectedParam, scenarios],
  );

  const filteredTableParams = useMemo(
    () => graph.parameters.filter((p) => matchesParamFilter(p)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [graph.parameters, query, impactFilter],
  );

  const filteredInvariants = useMemo(
    () => graph.invariants.filter((inv) => matchesInvariantFilter(inv)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [graph.invariants, query, impactFilter],
  );

  const filteredRegimes = useMemo(
    () => graph.regimes.filter((reg) => matchesRegimeFilter(reg)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [graph.regimes, query, impactFilter],
  );

  return (
    <div className="space-y-5">
      {/* Navy Header Banner */}
      <div className="rounded-xl bg-[#102a43] text-white p-6 shadow-sm border border-[#1f3f5d]">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-teal-200">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15">
                <Lock className="w-3 h-3" />
                Read-only Ontology {graph.version}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-500/20 border border-teal-400/30 text-teal-100">
                Schema {graph.schemaVersion}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight flex items-center gap-2.5">
              <GitBranch className="w-6 h-6 text-teal-300 shrink-0" />
              Ontology Lab &amp; Dependency Graph
            </h2>
            <p className="text-sm text-slate-200 leading-relaxed">
              Trace how the frozen 0.9.0 superintelligence ontology connects{" "}
              <strong className="text-white">
                {graph.summary.dimensionCount} subsystems / {graph.summary.parameterCount} parameters
              </strong>{" "}
              through{" "}
              <strong className="text-white">
                {graph.summary.invariantCount} cross-field invariants
              </strong>{" "}
              and{" "}
              <strong className="text-white">
                {graph.summary.regimeCount} regime tag rules
              </strong>{" "}
              into{" "}
              <strong className="text-white">
                {graph.summary.outputCount} downstream model outputs
              </strong>
              . Click any node to isolate its exact upstream and downstream dependencies.
            </p>
            <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-slate-100">
              <span className="px-2 py-0.5 rounded bg-white/10">
                {graph.summary.dimensionCount} subsystems
              </span>
              <span className="px-2 py-0.5 rounded bg-white/10">
                {graph.summary.parameterCount} params
              </span>
              <span className="px-2 py-0.5 rounded bg-white/10">
                {graph.summary.invariantCount} invariants
              </span>
              <span className="px-2 py-0.5 rounded bg-white/10">
                {graph.summary.regimeCount} regime tags
              </span>
              <span className="px-2 py-0.5 rounded bg-white/10">
                {graph.summary.discoveryPackCount} Discovery packs × {graph.summary.languageCount} langs
              </span>
            </div>
          </div>

          <div className="flex flex-col items-start lg:items-end gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleExportPdf()}
                disabled={exportingPdf}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-white/15 hover:bg-white/25 border border-white/25 text-white transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <FileText className="w-3.5 h-3.5" />
                {exportingPdf ? "Rendering PDF..." : "Export Ontology PDF"}
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/20 border border-white/20 text-white transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export Ontology JSON
              </button>
              <a
                href={routeHref("controlled", "mode=manual")}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-teal-500 hover:bg-teal-400 text-[#0c2336] transition whitespace-nowrap shrink-0"
              >
                Open Controlled Lab
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
            {pdfNotice && (
              <span className="font-mono text-[11px] text-teal-200">{pdfNotice}</span>
            )}
          </div>
        </div>
      </div>

      {/* Clickable KPI Filter Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {(
          [
            {
              key: "trajectory" as ImpactFilter,
              title: "Trajectory curve",
              value: graph.summary.trajectoryCount,
              sub: "Directly change numeric curves",
              activeBorder: "border-teal-500 ring-1 ring-teal-500 bg-teal-50/70",
              dot: "bg-teal-600",
            },
            {
              key: "regime_narrative" as ImpactFilter,
              title: "Regime & narrative",
              value: graph.summary.regimeNarrativeCount,
              sub: "Affect tags, prose & repair caps",
              activeBorder: "border-amber-500 ring-1 ring-amber-500 bg-amber-50/70",
              dot: "bg-amber-600",
            },
            {
              key: "inert" as ImpactFilter,
              title: "Inert in curves",
              value: graph.summary.inertCount,
              sub: "5 feed UQ · 1 rule-validated only",
              activeBorder: "border-slate-500 ring-1 ring-slate-500 bg-slate-100",
              dot: "bg-slate-500",
            },
            {
              key: "invariants" as ImpactFilter,
              title: "Cross-field rules",
              value: graph.summary.invariantCount,
              sub: "Soft repair invariants",
              activeBorder: "border-rose-500 ring-1 ring-rose-500 bg-rose-50/70",
              dot: "bg-rose-600",
            },
          ] as const
        ).map((card) => {
          const isActive = impactFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                setImpactFilter((prev) => (prev === card.key ? "all" : card.key));
                setSelection(null);
              }}
              className={`obs-card p-3.5 text-left transition cursor-pointer ${
                isActive ? card.activeBorder : "hover:border-slate-300"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${card.dot}`} />
                  {card.title}
                </span>
                {isActive && (
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                    Filtered
                  </span>
                )}
              </div>
              <div className="text-2xl font-semibold text-[#102a43] mt-1 tabular-nums">
                {card.value}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">{card.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Controls Bar: Search + Layer Toggles */}
      <div className="obs-card p-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search parameters, rules, tags, outputs…"
              className="w-full pl-8 pr-8 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {(selection || hasFilter) && (
            <button
              type="button"
              onClick={() => {
                setSelection(null);
                setSearchQuery("");
                setImpactFilter("all");
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition cursor-pointer"
            >
              <X className="w-3 h-3" />
              Clear selection
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500 mr-1 flex items-center gap-1">
            <Layers className="w-3.5 h-3.5" />
            Layers:
          </span>
          {EDGE_LAYER_META.map((layer) => {
            const on = activeLayers[layer.kind];
            return (
              <button
                key={layer.kind}
                type="button"
                onClick={() => toggleLayer(layer.kind)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                  on
                    ? layer.activeClass
                    : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
                }`}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: on ? "#ffffff" : layer.color }}
                />
                {layer.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Grid: Interactive SVG Graph + Contextual Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start">
        {/* SVG Dependency Graph */}
        <div className="obs-card overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-medium text-[#102a43]">
              Layered Ontology Dependency Graph
              <span className="text-slate-500 font-normal ml-2">
                ({graph.summary.parameterCount} params → {graph.summary.invariantCount} invariants +{" "}
                {graph.summary.regimeCount} regimes → {graph.summary.outputCount} outputs)
              </span>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-teal-600 inline-block" /> Trajectory
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-amber-600 inline-block" /> Regime
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 border-b border-dashed border-rose-600 inline-block" />{" "}
                Invariant
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="px-1 rounded bg-sky-100 text-sky-700 font-semibold text-[9px]">
                  D
                </span>{" "}
                Discovery
              </span>
            </div>
          </div>

          <div className="overflow-x-auto bg-white p-2">
            <svg
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className="w-full min-w-[840px] h-auto select-none block"
              role="img"
              aria-label="OASIOS 0.9.0 Ontology dependency graph linking 30 parameters to 8 cross-field invariants, 9 regime tags, and 8 model outputs"
            >
              {/* Subtle column backdrops */}
              <rect x={14} y={8} width={312} height={SVG_H - 16} rx={10} fill="#f8fafc" stroke="#e2e8f0" />
              <rect x={420} y={8} width={316} height={SVG_H - 16} rx={10} fill="#f8fafc" stroke="#e2e8f0" />
              <rect x={832} y={8} width={314} height={SVG_H - 16} rx={10} fill="#f8fafc" stroke="#e2e8f0" />

              {/* Column Headers */}
              <text x={PARAM_X} y={29} fontSize={11} fontWeight={700} fill="#102a43" letterSpacing={0.6}>
                1 · PARAMETERS (10 SUBSYSTEMS / 30)
              </text>
              <text x={MID_X} y={29} fontSize={11} fontWeight={700} fill="#102a43" letterSpacing={0.6}>
                2 · CROSS-FIELD INVARIANTS (8)
              </text>
              <text x={MID_X} y={456} fontSize={11} fontWeight={700} fill="#102a43" letterSpacing={0.6}>
                2B · REGIME TAG RULES (9)
              </text>
              <text x={OUT_X} y={29} fontSize={11} fontWeight={700} fill="#102a43" letterSpacing={0.6}>
                3 · DOWNSTREAM OUTPUTS (8)
              </text>

              {/* Soft divider between Invariants and Regime Tags */}
              <line x1={434} y1={432} x2={722} y2={432} stroke="#cbd5e1" strokeDasharray="4 4" />

              {/* --- EDGES LAYER (behind nodes) --- */}
              <g>
                {/* UQ Edges (slate dashed) */}
                {activeLayers.uq &&
                  graph.outputs
                    .filter((o) => o.category === "uq")
                    .flatMap((out) =>
                      out.inputs.map((pid) => {
                        const p1 = layout.paramPos.get(pid);
                        const p2 = layout.outPos.get(out.id);
                        if (!p1 || !p2) return null;
                        const active =
                          selection !== null &&
                          ((selection.kind === "parameter" && selection.id === pid) ||
                            (selection.kind === "output" && selection.id === out.id));
                        if (selection && !active) return null;
                        return (
                          <path
                            key={`uq:${pid}->${out.id}`}
                            d={bezierPath(PARAM_X + PARAM_W, p1.cy, OUT_X, p2.cy, 0.45)}
                            fill="none"
                            stroke="#64748b"
                            strokeWidth={active ? 1.8 : 0.8}
                            strokeDasharray="3 3"
                            strokeOpacity={active ? 0.85 : 0.14}
                          />
                        );
                      }),
                    )}

                {/* Output Edges: Trajectory (teal) & Narrative (amber/slate) */}
                {graph.outputs
                  .filter((o) => o.category !== "uq")
                  .flatMap((out) => {
                    const isNarrative = out.category === "narrative";
                    if (isNarrative && !activeLayers.regime) return [];
                    if (!isNarrative && !activeLayers.trajectory) return [];
                    const strokeColor = isNarrative ? "#d97706" : "#0d9488";
                    return out.inputs.map((pid) => {
                      const p1 = layout.paramPos.get(pid);
                      const p2 = layout.outPos.get(out.id);
                      if (!p1 || !p2) return null;
                      const active =
                        selection !== null &&
                        ((selection.kind === "parameter" && selection.id === pid) ||
                          (selection.kind === "output" && selection.id === out.id));
                      const filterMatch =
                        !selection &&
                        hasFilter &&
                        connected.paramIds.size === 0 &&
                        paramById.get(pid) &&
                        matchesParamFilter(paramById.get(pid)!);
                      if (selection && !active) {
                        return (
                          <path
                            key={`out:${pid}->${out.id}`}
                            d={bezierPath(PARAM_X + PARAM_W, p1.cy, OUT_X, p2.cy, 0.48)}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth={0.8}
                            strokeOpacity={0.05}
                          />
                        );
                      }
                      return (
                        <path
                          key={`out:${pid}->${out.id}`}
                          d={bezierPath(PARAM_X + PARAM_W, p1.cy, OUT_X, p2.cy, 0.48)}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={active ? 2.4 : filterMatch ? 1.5 : 1.05}
                          strokeOpacity={active ? 0.92 : filterMatch ? 0.5 : 0.16}
                        />
                      );
                    });
                  })}

                {/* Regime Tag Edges (amber) */}
                {activeLayers.regime &&
                  graph.regimes.flatMap((reg) =>
                    reg.inputs.map((pid) => {
                      const p1 = layout.paramPos.get(pid);
                      const p2 = layout.regPos.get(reg.id);
                      if (!p1 || !p2) return null;
                      const active =
                        selection !== null &&
                        ((selection.kind === "parameter" && selection.id === pid) ||
                          (selection.kind === "regime" && selection.id === reg.id));
                      return (
                        <path
                          key={`reg:${pid}->${reg.id}`}
                          d={bezierPath(PARAM_X + PARAM_W, p1.cy, MID_X, p2.cy, 0.5)}
                          fill="none"
                          stroke="#d97706"
                          strokeWidth={active ? 2.4 : 1.1}
                          strokeOpacity={selection ? (active ? 0.95 : 0.06) : 0.28}
                        />
                      );
                    }),
                  )}

                {/* Invariant Edges (rose dashed) */}
                {activeLayers.invariant &&
                  graph.invariants.flatMap((inv) => {
                    const pSrc = layout.paramPos.get(inv.sourceParam);
                    const pTgt = layout.paramPos.get(inv.targetParam);
                    const pInv = layout.invPos.get(inv.id);
                    if (!pSrc || !pTgt || !pInv) return null;
                    const active =
                      selection !== null &&
                      ((selection.kind === "invariant" && selection.id === inv.id) ||
                        (selection.kind === "parameter" &&
                          (selection.id === inv.sourceParam ||
                            selection.id === inv.targetParam)));
                    const opacity = selection ? (active ? 0.95 : 0.06) : 0.34;
                    const width = active ? 2.2 : 1.15;
                    return (
                      <g key={`inv:${inv.id}`}>
                        <path
                          d={bezierPath(PARAM_X + PARAM_W, pSrc.cy, MID_X, pInv.cy, 0.5)}
                          fill="none"
                          stroke="#e11d48"
                          strokeWidth={width}
                          strokeDasharray="4 3"
                          strokeOpacity={opacity}
                        />
                        <path
                          d={bezierPath(PARAM_X + PARAM_W, pTgt.cy, MID_X, pInv.cy, 0.5)}
                          fill="none"
                          stroke="#be123c"
                          strokeWidth={width}
                          strokeOpacity={opacity}
                        />
                        {active && (
                          <circle
                            cx={PARAM_X + PARAM_W + 1}
                            cy={pTgt.cy}
                            r={3.5}
                            fill="#be123c"
                          />
                        )}
                      </g>
                    );
                  })}
              </g>

              {/* --- COLUMN 1: GROUP HEADERS + 30 PARAMETER NODES --- */}
              {layout.groupHeaders.map((gh) => (
                <text
                  key={gh.key}
                  x={PARAM_X + 2}
                  y={gh.y}
                  fontSize={9.2}
                  fontWeight={700}
                  fill="#64748b"
                  letterSpacing={0.5}
                >
                  {truncateText(gh.label, 38)}
                </text>
              ))}

              {graph.parameters.map((param) => {
                const pos = layout.paramPos.get(param.id)!;
                const style = IMPACT_STYLE[param.impact];
                const isSelected =
                  selection?.kind === "parameter" && selection.id === param.id;
                const isConn = connected.paramIds.has(param.id);
                const matches = matchesParamFilter(param);
                const opacity = getNodeOpacity(isConn, matches);
                const hasPack = Boolean(param.discoveryPack);

                return (
                  <g
                    key={param.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    opacity={opacity}
                    className="cursor-pointer"
                    onClick={() => handleSelect({ kind: "parameter", id: param.id })}
                  >
                    <rect
                      width={PARAM_W}
                      height={PARAM_H}
                      rx={5}
                      fill={isSelected ? "#102a43" : style.svgFill}
                      stroke={
                        isSelected
                          ? "#14b8a6"
                          : hasPack && activeLayers.discovery && !selection
                            ? "#0284c7"
                            : style.svgStroke
                      }
                      strokeWidth={isSelected ? 2 : isConn && selection ? 1.6 : 1}
                    />
                    <circle
                      cx={10}
                      cy={PARAM_H / 2}
                      r={3.5}
                      fill={isSelected ? "#5eead4" : style.dot}
                    />
                    <text
                      x={20}
                      y={PARAM_H / 2 + 3.5}
                      fontSize={10.5}
                      fontWeight={isSelected ? 600 : 500}
                      fill={isSelected ? "#ffffff" : style.svgText}
                    >
                      {truncateText(param.shortLabel, hasPack ? 27 : 31)}
                    </text>
                    {hasPack && activeLayers.discovery && (
                      <g transform={`translate(${PARAM_W - 22}, 5)`}>
                        <rect
                          width={16}
                          height={14}
                          rx={3}
                          fill={isSelected ? "#38bdf8" : "#e0f2fe"}
                          stroke={isSelected ? "#e0f2fe" : "#7dd3fc"}
                          strokeWidth={0.8}
                        />
                        <text
                          x={8}
                          y={10.5}
                          fontSize={8.5}
                          fontWeight={700}
                          textAnchor="middle"
                          fill={isSelected ? "#082f49" : "#0369a1"}
                        >
                          D
                        </text>
                      </g>
                    )}
                    <title>
                      {param.id} ({style.label}) — {param.domainLabel}
                    </title>
                  </g>
                );
              })}

              {/* --- COLUMN 2A: 8 CROSS-FIELD INVARIANTS --- */}
              {graph.invariants.map((inv) => {
                const pos = layout.invPos.get(inv.id)!;
                const isSelected =
                  selection?.kind === "invariant" && selection.id === inv.id;
                const isConn = connected.invIds.has(inv.id);
                const matches = matchesInvariantFilter(inv);
                const opacity = getNodeOpacity(isConn, matches);

                return (
                  <g
                    key={inv.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    opacity={opacity}
                    className="cursor-pointer"
                    onClick={() => handleSelect({ kind: "invariant", id: inv.id })}
                  >
                    <rect
                      width={MID_W}
                      height={INV_H}
                      rx={6}
                      fill={isSelected ? "#881337" : "#fff1f2"}
                      stroke={isSelected ? "#fb7185" : "#fda4af"}
                      strokeWidth={isSelected ? 2 : isConn && selection ? 1.6 : 1}
                    />
                    <text
                      x={10}
                      y={15.5}
                      fontSize={9.6}
                      fontWeight={700}
                      fill={isSelected ? "#ffffff" : "#9f1239"}
                    >
                      {truncateText(inv.code, 38)}
                    </text>
                    <text
                      x={10}
                      y={29}
                      fontSize={8.9}
                      fill={isSelected ? "#ffe4e6" : "#be123c"}
                    >
                      {truncateText(`→ ${inv.repairAction}`, 44)}
                    </text>
                    <title>
                      {inv.code}: {inv.condition} → {inv.repairAction}
                    </title>
                  </g>
                );
              })}

              {/* --- COLUMN 2B: 9 REGIME TAG RULES --- */}
              {graph.regimes.map((reg) => {
                const pos = layout.regPos.get(reg.id)!;
                const isSelected =
                  selection?.kind === "regime" && selection.id === reg.id;
                const isConn = connected.regIds.has(reg.id);
                const matches = matchesRegimeFilter(reg);
                const opacity = getNodeOpacity(isConn, matches);
                const countInfo = regimeCounts[reg.tag];

                return (
                  <g
                    key={reg.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    opacity={opacity}
                    className="cursor-pointer"
                    onClick={() => handleSelect({ kind: "regime", id: reg.id })}
                  >
                    <rect
                      width={MID_W}
                      height={REG_H}
                      rx={6}
                      fill={isSelected ? "#78350f" : "#fffbeb"}
                      stroke={isSelected ? "#fbbf24" : "#fcd34d"}
                      strokeWidth={isSelected ? 2 : isConn && selection ? 1.6 : 1}
                    />
                    <text
                      x={10}
                      y={17}
                      fontSize={9.8}
                      fontWeight={700}
                      fill={isSelected ? "#ffffff" : "#92400e"}
                    >
                      {truncateText(reg.tag, 33)}
                    </text>
                    <text
                      x={10}
                      y={32}
                      fontSize={8.9}
                      fill={isSelected ? "#fde68a" : "#b45309"}
                    >
                      {reg.group} · {reg.inputs.length} input
                      {reg.inputs.length === 1 ? "" : "s"}
                    </text>
                    {empiricalScenarioCount > 0 && countInfo && (
                      <g transform={`translate(${MID_W - 56}, 10)`}>
                        <rect
                          width={48}
                          height={20}
                          rx={4}
                          fill={isSelected ? "#b45309" : "#fef3c7"}
                          stroke={isSelected ? "#fde68a" : "#f59e0b"}
                          strokeWidth={0.7}
                        />
                        <text
                          x={24}
                          y={13.5}
                          fontSize={8.8}
                          fontWeight={700}
                          textAnchor="middle"
                          fill={isSelected ? "#ffffff" : "#92400e"}
                        >
                          {countInfo.sharePct}%
                        </text>
                      </g>
                    )}
                    <title>
                      {reg.tag} ({reg.group}): {reg.ruleText}
                    </title>
                  </g>
                );
              })}

              {/* --- COLUMN 3: 8 DOWNSTREAM OUTPUTS --- */}
              {graph.outputs.map((out) => {
                const pos = layout.outPos.get(out.id)!;
                const cat = OUTPUT_CATEGORY_META[out.category];
                const isSelected =
                  selection?.kind === "output" && selection.id === out.id;
                const isConn = connected.outIds.has(out.id);
                const matches = matchesOutputFilter(out);
                const opacity = getNodeOpacity(isConn, matches);

                return (
                  <g
                    key={out.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    opacity={opacity}
                    className="cursor-pointer"
                    onClick={() => handleSelect({ kind: "output", id: out.id })}
                  >
                    <rect
                      width={OUT_W}
                      height={OUT_H}
                      rx={8}
                      fill={isSelected ? "#102a43" : cat.fill}
                      stroke={isSelected ? "#2dd4bf" : cat.stroke}
                      strokeWidth={isSelected ? 2.2 : isConn && selection ? 1.8 : 1.2}
                    />
                    <text
                      x={14}
                      y={24}
                      fontSize={12.5}
                      fontWeight={700}
                      fill={isSelected ? "#ffffff" : "#102a43"}
                    >
                      {out.label}
                    </text>
                    <text
                      x={14}
                      y={42}
                      fontSize={9.6}
                      fill={isSelected ? "#cbd5e1" : "#475569"}
                    >
                      {truncateText(out.description, 42)}
                    </text>
                    <text
                      x={14}
                      y={58}
                      fontSize={9}
                      fontWeight={600}
                      fill={isSelected ? "#5eead4" : cat.stroke}
                    >
                      {cat.label} · {out.inputs.length} input
                      {out.inputs.length === 1 ? "" : "s"}
                    </text>
                    <title>
                      {out.label}: {out.description}
                    </title>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Contextual Inspector Panel */}
        <aside className="obs-card p-4 space-y-4 xl:sticky xl:top-4">
          {!selection && (
            <div className="py-10 text-center space-y-2">
              <Sparkles className="w-8 h-8 text-teal-600 mx-auto" />
              <h3 className="text-sm font-semibold text-[#102a43]">
                Select any node to inspect
              </h3>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                Click any parameter, cross-field invariant, regime tag, or downstream output in the graph to view its domain, empirical sensitivity, rules, and live corpus distribution.
              </p>
            </div>
          )}

          {selectedParam && (
            <ParameterInspector
              param={selectedParam}
              stats={selectedParamStats}
              empiricalScenarioCount={empiricalScenarioCount}
              invariants={graph.invariants.filter(
                (i) => i.sourceParam === selectedParam.id || i.targetParam === selectedParam.id,
              )}
              regimes={graph.regimes.filter((r) => r.inputs.includes(selectedParam.id))}
              outputs={graph.outputs.filter((o) => o.inputs.includes(selectedParam.id))}
              expandAliases={expandAliases}
              onToggleAliases={() => setExpandAliases((v) => !v)}
              onJump={handleSelect}
            />
          )}

          {selectedInvariant && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-rose-50 text-rose-800 border border-rose-200">
                  <ShieldAlert className="w-3 h-3" />
                  Soft cross-field invariant
                </span>
                <h3 className="text-sm font-semibold text-[#102a43] font-mono break-all">
                  {selectedInvariant.code}
                </h3>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Condition
                  </div>
                  <div className="font-mono text-slate-800 mt-0.5">
                    {selectedInvariant.condition}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Automatic repair action
                  </div>
                  <div className="font-medium text-rose-800 mt-0.5">
                    {selectedInvariant.repairAction}
                  </div>
                </div>
              </div>

              {selectedInvariant.indirectNote && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                  {selectedInvariant.indirectNote}
                </div>
              )}

              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-slate-600 uppercase tracking-wide">
                  Linked parameters
                </div>
                {[
                  { role: "Trigger source", id: selectedInvariant.sourceParam },
                  { role: "Repaired target", id: selectedInvariant.targetParam },
                ].map((item) => {
                  const p = paramById.get(item.id);
                  if (!p) return null;
                  return (
                    <button
                      key={item.role}
                      type="button"
                      onClick={() => handleSelect({ kind: "parameter", id: p.id })}
                      className="w-full text-left p-2.5 rounded-lg border border-slate-200 hover:border-teal-400 hover:bg-teal-50/40 transition cursor-pointer"
                    >
                      <div className="text-[10px] text-slate-500 uppercase font-medium">
                        {item.role}
                      </div>
                      <div className="text-xs font-semibold text-[#102a43]">{p.label}</div>
                      <div className="text-[11px] text-slate-500 font-mono truncate">{p.id}</div>
                    </button>
                  );
                })}
              </div>

              <a
                href={routeHref("controlled", "mode=manual")}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#102a43] hover:bg-[#1f3f5d] text-white transition"
              >
                Test in Controlled Lab
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          {selectedRegime && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                  Regime tag · {selectedRegime.group}
                </span>
                <h3 className="text-sm font-semibold text-[#102a43] font-mono break-all">
                  {selectedRegime.tag}
                </h3>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Classification rule
                </div>
                <div className="font-mono text-slate-800 leading-relaxed">
                  {selectedRegime.ruleText}
                </div>
              </div>

              <div className="rounded-lg bg-amber-50/60 border border-amber-200 p-3 text-xs">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                  Live corpus prevalence
                </div>
                {empiricalScenarioCount === 0 ? (
                  <p className="text-slate-600 mt-1">
                    No saved non-controlled scenarios yet.
                  </p>
                ) : (
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-xl font-semibold text-[#102a43] tabular-nums">
                      {regimeCounts[selectedRegime.tag]?.count ?? 0} / {empiricalScenarioCount}
                    </span>
                    <span className="text-amber-900 font-medium">
                      ({regimeCounts[selectedRegime.tag]?.sharePct ?? 0}%)
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-600 uppercase tracking-wide">
                  Input parameters ({selectedRegime.inputs.length})
                </div>
                {selectedRegime.inputs.map((pid) => {
                  const p = paramById.get(pid);
                  if (!p) return null;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => handleSelect({ kind: "parameter", id: pid })}
                      className="w-full text-left px-2.5 py-2 rounded-lg border border-slate-200 hover:border-teal-400 hover:bg-teal-50/40 transition cursor-pointer"
                    >
                      <div className="text-xs font-medium text-[#102a43]">{p.label}</div>
                      <div className="text-[11px] text-slate-500 font-mono truncate">{pid}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {selectedOutput && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border ${
                    OUTPUT_CATEGORY_META[selectedOutput.category].badgeClass
                  }`}
                >
                  {OUTPUT_CATEGORY_META[selectedOutput.category].label}
                </span>
                <h3 className="text-base font-semibold text-[#102a43]">
                  {selectedOutput.label}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {selectedOutput.description}
                </p>
              </div>

              <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
                <div className="text-[11px] font-semibold text-slate-600 uppercase tracking-wide sticky top-0 bg-white pb-1">
                  Connected inputs ({selectedOutput.inputs.length})
                </div>
                {selectedOutput.inputs.map((pid) => {
                  const p = paramById.get(pid);
                  if (!p) return null;
                  const style = IMPACT_STYLE[p.impact];
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => handleSelect({ kind: "parameter", id: pid })}
                      className="w-full text-left px-2.5 py-2 rounded-lg border border-slate-200 hover:border-teal-400 hover:bg-teal-50/40 transition cursor-pointer flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#102a43] truncate">
                          {p.shortLabel}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono truncate">
                          {p.sectionLabel}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium border ${style.bg} ${style.border} ${style.text}`}
                      >
                        {style.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Reference Tables Tabs */}
      <div className="obs-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 border-b border-slate-200 bg-slate-50/60">
          <div className="flex items-center gap-1">
            {(
              [
                { id: "parameters" as ReferenceTab, label: `Parameter Matrix (${filteredTableParams.length})` },
                { id: "invariants" as ReferenceTab, label: `Cross-Field Rules (${filteredInvariants.length})` },
                { id: "regimes" as ReferenceTab, label: `Regime Tag Rules (${filteredRegimes.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setReferenceTab(tab.id)}
                className={`px-3.5 py-2 text-xs font-medium border-b-2 transition cursor-pointer ${
                  referenceTab === tab.id
                    ? "border-teal-600 text-[#102a43] bg-white rounded-t-md"
                    : "border-transparent text-slate-500 hover:text-slate-700"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500 pb-2">
            Live stats exclude controlled counterfactuals ({empiricalScenarioCount} saved empirical scenarios)
          </span>
        </div>

        <ObsScrollRegion label="Ontology reference table">
          {referenceTab === "parameters" && (
            <table className="obs-density-table w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <th className="py-2.5 px-3 font-semibold">Parameter</th>
                  <th className="py-2.5 px-3 font-semibold">Subsystem</th>
                  <th className="py-2.5 px-3 font-semibold">Type &amp; Domain</th>
                  <th className="py-2.5 px-3 font-semibold">Impact Class</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Traj Δ</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Regime Δ</th>
                  <th className="py-2.5 px-3 font-semibold text-right">UQ Δ</th>
                  <th className="py-2.5 px-3 font-semibold">Discovery</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTableParams.map((p) => {
                  const style = IMPACT_STYLE[p.impact];
                  const selected =
                    selection?.kind === "parameter" && selection.id === p.id;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => handleSelect({ kind: "parameter", id: p.id })}
                      className={`cursor-pointer transition ${
                        selected ? "bg-teal-50/70" : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-[#102a43]">{p.shortLabel}</div>
                        <div className="font-mono text-[10px] text-slate-500">{p.id}</div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                        {p.sectionLabel}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-mono text-[11px] text-slate-700">{p.type}</span>
                        <div className="text-[10px] text-slate-500 max-w-xs truncate" title={p.domainLabel}>
                          {p.domainLabel}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border ${style.bg} ${style.border} ${style.text}`}
                        >
                          {style.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-mono text-slate-700">
                        {p.audit.trajectory_change_count}/{p.audit.evaluated_count}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-mono text-slate-700">
                        {p.audit.regime_narrative_change_count}/{p.audit.evaluated_count}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-mono text-slate-700">
                        {p.audit.uncertainty_change_count}/{p.audit.evaluated_count}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {p.discoveryPack ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-sky-50 text-sky-800 border border-sky-200">
                            <Globe2 className="w-3 h-3" />
                            {p.discoveryPack.aliasCount} aliases
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredTableParams.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-slate-500">
                      No parameters match the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {referenceTab === "invariants" && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <th className="py-2.5 px-3 font-semibold">Rule Code</th>
                  <th className="py-2.5 px-3 font-semibold">Condition</th>
                  <th className="py-2.5 px-3 font-semibold">Repair Action</th>
                  <th className="py-2.5 px-3 font-semibold">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInvariants.map((inv) => {
                  const selected =
                    selection?.kind === "invariant" && selection.id === inv.id;
                  return (
                    <tr
                      key={inv.id}
                      onClick={() => handleSelect({ kind: "invariant", id: inv.id })}
                      className={`cursor-pointer transition ${
                        selected ? "bg-rose-50/70" : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="py-2.5 px-3 font-mono font-semibold text-rose-800 whitespace-nowrap">
                        {inv.code}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700">
                        {inv.condition}
                      </td>
                      <td className="py-2.5 px-3 text-[#102a43] font-medium">
                        {inv.repairAction}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 max-w-xs">
                        {inv.indirectNote ?? "Soft repair invariant enforced before trajectory assembly."}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {referenceTab === "regimes" && (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <th className="py-2.5 px-3 font-semibold">Regime Tag</th>
                  <th className="py-2.5 px-3 font-semibold">Group</th>
                  <th className="py-2.5 px-3 font-semibold">Boolean Rule</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Corpus Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRegimes.map((reg) => {
                  const selected =
                    selection?.kind === "regime" && selection.id === reg.id;
                  const stats = regimeCounts[reg.tag];
                  return (
                    <tr
                      key={reg.id}
                      onClick={() => handleSelect({ kind: "regime", id: reg.id })}
                      className={`cursor-pointer transition ${
                        selected ? "bg-amber-50/70" : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="py-2.5 px-3 font-mono font-semibold text-amber-900 whitespace-nowrap">
                        {reg.tag}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                        {reg.group}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700">
                        {reg.ruleText}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums">
                        {empiricalScenarioCount === 0 ? (
                          <span className="text-slate-600" aria-label="Unavailable">—</span>
                        ) : (
                          <span className="font-medium text-[#102a43]">
                            {stats?.count ?? 0}/{empiricalScenarioCount} ({stats?.sharePct ?? 0}%)
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </ObsScrollRegion>
      </div>

      <EmergenceOntologyV2Panel scenarios={scenarios} />
    </div>
  );
}

function ParameterInspector({
  param,
  stats,
  empiricalScenarioCount,
  invariants,
  regimes,
  outputs,
  expandAliases,
  onToggleAliases,
  onJump,
}: {
  param: OntologyParameterNode;
  stats: ReturnType<typeof computeParameterCorpusStats> | null;
  empiricalScenarioCount: number;
  invariants: OntologyInvariantNode[];
  regimes: OntologyRegimeNode[];
  outputs: OntologyOutputNode[];
  expandAliases: boolean;
  onToggleAliases: () => void;
  onJump: (sel: OntologySelection) => void;
}) {
  const style = IMPACT_STYLE[param.impact];
  const { audit } = param;

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border ${style.bg} ${style.border} ${style.text}`}
          >
            {style.label}
          </span>
          <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-mono bg-slate-100 text-slate-700 border border-slate-200">
            {param.type}
          </span>
        </div>
        <h3 className="text-base font-semibold text-[#102a43]">{param.label}</h3>
        <div className="font-mono text-[11px] text-slate-500 break-all">{param.id}</div>
        <p className="text-xs text-slate-600 leading-relaxed">{param.description}</p>
      </div>

      {/* Domain */}
      <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          Schema domain ({param.sectionLabel})
        </div>
        {param.enumValues ? (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {param.enumValues.map((v) => (
              <span
                key={v}
                className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10.5px] text-slate-700"
              >
                {v}
              </span>
            ))}
          </div>
        ) : (
          <div className="font-mono text-slate-800">
            Range: [{param.min ?? 0}, {param.max ?? 1}] ({param.type})
          </div>
        )}
        {param.impactNote && (
          <p className="text-[11px] text-slate-600 pt-1 border-t border-slate-200">
            {param.impactNote}
          </p>
        )}
      </div>

      {/* Empirical Sensitivity Audit */}
      <div className="rounded-lg border border-slate-200 p-3 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Empirical audit (parameterAudit)
          </span>
          <span className="text-[10px] text-slate-500 tabular-nums">
            n={audit.evaluated_count} eval
            {audit.rejected_count > 0 ? ` · ${audit.rejected_count} rej` : ""}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "Trajectory", val: audit.trajectory_change_count, color: "bg-teal-600" },
            { label: "Regime/Text", val: audit.regime_narrative_change_count, color: "bg-amber-500" },
            { label: "UQ Bounds", val: audit.uncertainty_change_count, color: "bg-slate-500" },
          ].map((m) => {
            const pct =
              audit.evaluated_count > 0
                ? Math.round((m.val / audit.evaluated_count) * 100)
                : 0;
            return (
              <div key={m.label} className="space-y-1">
                <div className="text-[10px] text-slate-500">{m.label}</div>
                <div className="text-sm font-semibold text-[#102a43] tabular-nums">
                  {m.val}
                  <span className="text-[10px] font-normal text-slate-400">
                    /{audit.evaluated_count}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div className={`h-full ${m.color}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Corpus Spread */}
      <div className="rounded-lg border border-slate-200 p-3 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Live corpus distribution
          </span>
          <span className="text-[10px] text-slate-500 tabular-nums">
            {stats?.count ?? 0}/{empiricalScenarioCount} scenarios
          </span>
        </div>
        {!stats || stats.count === 0 ? (
          <p className="text-[11px] text-slate-500">
            No saved non-controlled scenarios contain this field yet.
          </p>
        ) : stats.numeric ? (
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded bg-slate-50 p-1.5">
              <div className="text-[10px] text-slate-500">Min</div>
              <div className="font-mono font-semibold text-[#102a43] tabular-nums">
                {stats.numeric.min}
              </div>
            </div>
            <div className="rounded bg-teal-50 p-1.5">
              <div className="text-[10px] text-teal-700">Mean</div>
              <div className="font-mono font-semibold text-teal-900 tabular-nums">
                {stats.numeric.mean}
              </div>
            </div>
            <div className="rounded bg-slate-50 p-1.5">
              <div className="text-[10px] text-slate-500">Max</div>
              <div className="font-mono font-semibold text-[#102a43] tabular-nums">
                {stats.numeric.max}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            {stats.enumCounts?.map((row) => (
              <div key={row.value} className="space-y-0.5">
                <div className="flex justify-between text-[11px]">
                  <span className="font-mono text-slate-700 truncate">{row.value}</span>
                  <span className="text-slate-500 tabular-nums shrink-0 ml-2">
                    {row.count} ({row.sharePct}%)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-teal-600"
                    style={{ width: `${row.sharePct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Connected Invariants, Regimes, Outputs */}
      {(invariants.length > 0 || regimes.length > 0 || outputs.length > 0) && (
        <div className="space-y-2.5 text-xs">
          {invariants.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-rose-700">
                Cross-field invariants ({invariants.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {invariants.map((inv) => (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => onJump({ kind: "invariant", id: inv.id })}
                    className="px-2 py-1 rounded text-[10.5px] font-mono bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 transition cursor-pointer"
                  >
                    {inv.code}
                  </button>
                ))}
              </div>
            </div>
          )}

          {regimes.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">
                Regime tags ({regimes.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {regimes.map((reg) => (
                  <button
                    key={reg.id}
                    type="button"
                    onClick={() => onJump({ kind: "regime", id: reg.id })}
                    className="px-2 py-1 rounded text-[10.5px] font-mono bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition cursor-pointer"
                  >
                    {reg.tag}
                  </button>
                ))}
              </div>
            </div>
          )}

          {outputs.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-teal-700">
                Downstream outputs ({outputs.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {outputs.map((out) => (
                  <button
                    key={out.id}
                    type="button"
                    onClick={() => onJump({ kind: "output", id: out.id })}
                    className="px-2 py-1 rounded text-[10.5px] font-medium bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 transition cursor-pointer"
                  >
                    {out.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Discovery Multilingual Aliases */}
      {param.discoveryPack && (
        <div className="rounded-lg bg-sky-50/70 border border-sky-200 p-3 space-y-2 text-xs">
          <button
            type="button"
            onClick={onToggleAliases}
            className="w-full flex items-center justify-between text-left cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5 font-semibold text-sky-900">
              <Globe2 className="w-3.5 h-3.5 text-sky-600" />
              Discovery Concept Pack
            </span>
            <span className="text-[10.5px] font-medium text-sky-700">
              {param.discoveryPack.aliasCount} aliases · 20 langs{" "}
              {expandAliases ? "▲" : "▼"}
            </span>
          </button>
          {expandAliases && (
            <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pt-1 border-t border-sky-200/70">
              {param.discoveryPack.sampleAliases.map((a) => (
                <div key={a.language} className="bg-white/80 rounded px-2 py-1 border border-sky-100">
                  <span className="font-mono font-bold uppercase text-[9.5px] text-sky-700 mr-1.5">
                    {a.language}
                  </span>
                  <span className="text-[10.5px] text-slate-700 break-words">
                    {a.terms}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <a
        href={routeHref("controlled", "mode=manual")}
        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#102a43] hover:bg-[#1f3f5d] text-white transition"
      >
        Test in Controlled Lab
        <ArrowRight className="w-3.5 h-3.5" />
      </a>
    </div>
  );
}
