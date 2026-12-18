import { useMemo, useState } from "react";
import type {
  AsiAlignmentPosture,
  AsiInstanceSpec,
  AsiInteractionEdge,
  AsiInteractionType,
  AsiSponsorType,
  MultiAsiComposition,
} from "../types";

function readable(token: string): string {
  return token.replace(/_/g, " ");
}

const SPONSOR_COLORS: Record<AsiSponsorType, string> = {
  company: "#0284c7",
  state: "#4f46e5",
  consortium: "#059669",
  open_collective: "#d97706",
  autonomous_entity: "#e11d48",
};

const EDGE_COLORS: Record<AsiInteractionType, string> = {
  alliance: "#059669",
  cognitive_trade: "#0d9488",
  treaty_verification: "#4f46e5",
  substrate_fork: "#7c3aed",
  containment_guard: "#d97706",
  compute_rivalry: "#ea580c",
  adversarial_probe: "#e11d48",
};

const ALIGNMENT_TEXT_CLASS: Record<AsiAlignmentPosture, string> = {
  verified_corrigible: "text-emerald-700",
  conditionally_stable: "text-indigo-700",
  fragile: "text-amber-700",
  deceptive_compliant: "text-rose-700",
  unaligned: "text-rose-800",
};

export function MultiAsiTopology({
  composition,
  compact = false,
}: {
  composition: MultiAsiComposition;
  compact?: boolean;
}) {
  const {
    asi_instances: instances,
    interaction_edges: edges,
    ecosystem_regime: regime,
    ecosystem_metrics: metrics,
  } = composition;

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    instances[0]?.id ?? null
  );
  const [selectedEdgeIdx, setSelectedEdgeIdx] = useState<number | null>(null);

  const denseRoster = instances.length > 6;
  const width = denseRoster ? 580 : 520;
  const height = denseRoster ? 380 : 340;
  const cx = width / 2;
  const cy = height / 2;
  const orbitR =
    instances.length <= 2
      ? 105
      : instances.length === 3
        ? 108
        : instances.length <= 6
          ? 116
          : 128;

  const positioned = useMemo(() => {
    return instances.map((inst, idx) => {
      const angle = (Math.PI * 2 * idx) / Math.max(1, instances.length) - Math.PI / 2;
      const x = cx + orbitR * Math.cos(angle);
      const y = cy + orbitR * Math.sin(angle);
      const radius = denseRoster
        ? 12.5 + Math.sqrt(Math.max(0.04, inst.capability_share)) * 17
        : 18 + Math.sqrt(Math.max(0.05, inst.capability_share)) * 22;
      return { inst, x, y, radius, angle };
    });
  }, [instances, cx, cy, orbitR, denseRoster]);

  const posById = useMemo(() => {
    const m = new Map<string, (typeof positioned)[number]>();
    for (const p of positioned) m.set(p.inst.id, p);
    return m;
  }, [positioned]);

  const activeNode: AsiInstanceSpec | null =
    instances.find((i) => i.id === selectedNodeId) ?? instances[0] ?? null;
  const activeEdge: AsiInteractionEdge | null =
    selectedEdgeIdx !== null ? edges[selectedEdgeIdx] ?? null : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded border border-slate-200 bg-slate-50 p-3">
          <div className="text-[11px] font-medium text-slate-500">Ecosystem Regime</div>
          <div className="mt-1 text-xs font-semibold text-slate-900">
            {readable(regime)}
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-slate-500">
            {readable(metrics.shared_governance_protocol)}
          </div>
        </div>

        <div className="rounded border border-slate-200 bg-slate-50 p-3">
          <div className="text-[11px] font-medium text-slate-500">Heterogeneity</div>
          <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-slate-900">
            {metrics.asi_count} ASIs · {metrics.distinct_substrates} substrates
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-slate-500">
            {metrics.engineered_count} eng / {metrics.emergent_count} emerg ·{" "}
            {metrics.forked_instance_count} forked
          </div>
        </div>

        <div className="rounded border border-slate-200 bg-slate-50 p-3">
          <div className="text-[11px] font-medium text-slate-500">
            Power HHI & Stability
          </div>
          <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-slate-900">
            HHI={metrics.power_asymmetry_hhi.toFixed(3)} · stab=
            {(metrics.coordination_stability * 100).toFixed(0)}%
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-slate-500">
            {metrics.distinct_architectures} distinct architectures
          </div>
        </div>

        <div className="rounded border border-slate-200 bg-slate-50 p-3">
          <div className="text-[11px] font-medium text-slate-500">Flashpoint Risk</div>
          <div
            className={`mt-1 font-mono text-xs font-semibold tabular-nums ${
              metrics.escalatory_flashpoint_risk >= 0.6
                ? "text-rose-700"
                : metrics.escalatory_flashpoint_risk >= 0.35
                ? "text-amber-700"
                : "text-emerald-700"
            }`}
          >
            {(metrics.escalatory_flashpoint_risk * 100).toFixed(1)}%
          </div>
          <div className="mt-0.5 font-mono text-[10.5px] text-slate-500">
            {edges.length} active interaction edges
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded border border-slate-200 bg-white p-3 lg:col-span-7">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-800">
              Multi-ASI Interaction Topology
            </span>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[10px]">
              <span className="text-sky-700">company</span>
              <span className="text-indigo-700">state</span>
              <span className="text-emerald-700">consortium</span>
              <span className="text-amber-700">open</span>
              <span className="text-rose-700">autonomous</span>
            </div>
          </div>

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full select-none"
            role="img"
            aria-label="Multi-ASI Interaction Graph"
          >
            <circle
              cx={cx}
              cy={cy}
              r={orbitR}
              fill="none"
              stroke="#e2e8f0"
              strokeWidth="1"
              strokeDasharray="3 3"
            />

            {edges.map((edge, idx) => {
              const a = posById.get(edge.source_asi_id);
              const b = posById.get(edge.target_asi_id);
              if (!a || !b) return null;
              const stroke = EDGE_COLORS[edge.relation_type] ?? "#64748b";
              const isSelected = selectedEdgeIdx === idx;
              const midX = (a.x + b.x) / 2;
              const midY = (a.y + b.y) / 2;
              return (
                <g
                  key={`${edge.source_asi_id}-${edge.target_asi_id}`}
                  className="cursor-pointer"
                  onClick={() => setSelectedEdgeIdx(idx)}
                  onMouseEnter={() => setSelectedEdgeIdx(idx)}
                >
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={stroke}
                    strokeOpacity={isSelected ? 0.95 : denseRoster ? 0.35 : 0.65}
                    strokeWidth={
                      isSelected
                        ? 3.2
                        : denseRoster
                          ? 0.85 + edge.coupling_strength * 1.25
                          : 1.3 + edge.coupling_strength * 2.2
                    }
                    strokeDasharray={edge.trust_level < 0 ? "5 4" : undefined}
                  />
                  <circle
                    cx={midX}
                    cy={midY}
                    r={isSelected ? 4.5 : denseRoster ? 2.1 : 3}
                    fill={stroke}
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                </g>
              );
            })}

            {positioned.map(({ inst, x, y, radius, angle }) => {
              const fill = SPONSOR_COLORS[inst.sponsor_type] ?? "#475569";
              const isSelected = activeNode?.id === inst.id;
              const isEmergent =
                inst.origin_type === "emergent" || inst.origin_type === "self_bootstrapped";
              const isHybrid = inst.origin_type === "hybrid_evolved";
              const labelDist = radius + (denseRoster ? 11 : 14);
              const lx = x + Math.cos(angle) * labelDist;
              const ly = y + Math.sin(angle) * labelDist;
              const anchor =
                Math.abs(Math.cos(angle)) < 0.25
                  ? "middle"
                  : Math.cos(angle) > 0
                  ? "start"
                  : "end";

              return (
                <g
                  key={inst.id}
                  className="cursor-pointer"
                  onClick={() => {
                    setSelectedNodeId(inst.id);
                    setSelectedEdgeIdx(null);
                  }}
                >
                  {(isEmergent || isHybrid || isSelected) && (
                    <circle
                      cx={x}
                      cy={y}
                      r={radius + 4}
                      fill="none"
                      stroke={isSelected ? "#0f172a" : fill}
                      strokeWidth={isSelected ? 1.8 : 1.2}
                      strokeDasharray={isEmergent ? "3 2.5" : undefined}
                    />
                  )}
                  <circle
                    cx={x}
                    cy={y}
                    r={radius}
                    fill={fill}
                    fillOpacity={0.9}
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                  <text
                    x={x}
                    y={y + 3.5}
                    textAnchor="middle"
                    className={`fill-white font-mono font-bold ${denseRoster ? "text-[9px]" : "text-[10px]"}`}
                  >
                    {Math.round(inst.capability_share * 100)}%
                  </text>
                  <text
                    x={lx}
                    y={ly + 3}
                    textAnchor={anchor}
                    className={`fill-slate-900 font-sans font-semibold ${denseRoster ? "text-[9.5px]" : "text-[10.5px]"}`}
                  >
                    {inst.codename}
                  </text>
                  <text
                    x={lx}
                    y={ly + (denseRoster ? 12.5 : 14)}
                    textAnchor={anchor}
                    className={`fill-slate-500 font-mono ${denseRoster ? "text-[7.5px]" : "text-[8.5px]"}`}
                  >
                    {readable(inst.substrate)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="space-y-3 lg:col-span-5">
          {activeNode && (
            <div className="rounded border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-slate-900">{activeNode.codename}</div>
                  <div className="font-mono text-[11px] text-slate-600">
                    {activeNode.sponsor_name} · {readable(activeNode.sponsor_type)}
                  </div>
                </div>
                <span className="font-mono text-[11px] font-semibold tabular-nums text-indigo-700">
                  {Math.round(activeNode.capability_share * 100)}% share
                </span>
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 font-mono text-[11px]">
                <div>
                  <span className="text-slate-500">origin: </span>
                  <span className="text-slate-800">{readable(activeNode.origin_type)}</span>
                </div>
                <div>
                  <span className="text-slate-500">lineage: </span>
                  <span className="text-slate-800">
                    {readable(activeNode.instance_lineage)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">substrate: </span>
                  <span className="text-slate-800">{readable(activeNode.substrate)}</span>
                </div>
                <div>
                  <span className="text-slate-500">arch: </span>
                  <span className="text-slate-800">{readable(activeNode.architecture)}</span>
                </div>
                <div>
                  <span className="text-slate-500">autonomy: </span>
                  <span className="tabular-nums text-slate-800">
                    {activeNode.autonomy_level.toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">emerges: </span>
                  <span className="tabular-nums text-slate-800">
                    y{activeNode.emergence_year}
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="text-slate-500">alignment: </span>
                  <span
                    className={`font-semibold ${
                      ALIGNMENT_TEXT_CLASS[activeNode.alignment_posture]
                    }`}
                  >
                    {readable(activeNode.alignment_posture)}
                  </span>
                  <span className="text-slate-500"> · obj: </span>
                  <span className="text-slate-800">
                    {readable(activeNode.strategic_objective)}
                  </span>
                </div>
              </div>

              {activeNode.source_scenario_title && (
                <div className="mt-2 border-t border-slate-200 pt-2 text-[11px] text-slate-600">
                  Promoted from scenario:{" "}
                  <span className="font-medium text-slate-800">
                    {activeNode.source_scenario_title}
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="rounded border border-slate-200 bg-white p-3.5 text-xs">
            <div className="mb-2 font-semibold text-slate-900">
              Pairwise Interaction Couplings ({edges.length})
            </div>
            <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
              {edges.map((edge, idx) => {
                const a = instances.find((i) => i.id === edge.source_asi_id);
                const b = instances.find((i) => i.id === edge.target_asi_id);
                const isSelected = activeEdge === edge;
                return (
                  <button
                    key={`${edge.source_asi_id}-${edge.target_asi_id}`}
                    type="button"
                    onClick={() => setSelectedEdgeIdx(idx)}
                    className={`w-full rounded border px-2.5 py-2 text-left transition ${
                      isSelected
                        ? "border-indigo-400 bg-indigo-50/50"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                      <span className="font-semibold text-slate-800">
                        {a?.codename ?? edge.source_asi_id} ↔{" "}
                        {b?.codename ?? edge.target_asi_id}
                      </span>
                      <span
                        className="font-semibold"
                        style={{ color: EDGE_COLORS[edge.relation_type] }}
                      >
                        {readable(edge.relation_type)}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] leading-snug text-slate-600">
                      {edge.mechanism}
                    </div>
                    <div className="mt-1 font-mono text-[10px] tabular-nums text-slate-500">
                      coupling={edge.coupling_strength.toFixed(2)} · trust=
                      {edge.trust_level >= 0 ? "+" : ""}
                      {edge.trust_level.toFixed(2)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {!compact && (
        <div className="overflow-x-auto rounded border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-medium">ASI Codename</th>
                <th className="px-3 py-2 font-medium">Origin / Lineage</th>
                <th className="px-3 py-2 font-medium">Sponsor</th>
                <th className="px-3 py-2 font-medium">Substrate / Architecture</th>
                <th className="px-3 py-2 font-medium">Alignment & Objective</th>
                <th className="px-3 py-2 text-right font-medium">Share / Auto / Yr</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {instances.map((inst) => (
                <tr
                  key={inst.id}
                  onClick={() => setSelectedNodeId(inst.id)}
                  className="cursor-pointer hover:bg-slate-50"
                >
                  <td className="px-3 py-2 font-semibold text-slate-900">
                    {inst.codename}
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                    {readable(inst.origin_type)} · {readable(inst.instance_lineage)}
                  </td>
                  <td className="px-3 py-2 text-slate-700">
                    <div>{inst.sponsor_name}</div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {readable(inst.sponsor_type)}
                    </div>
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                    <div>{readable(inst.substrate)}</div>
                    <div className="text-[10px] text-slate-500">
                      {readable(inst.architecture)}
                    </div>
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px]">
                    <div className={ALIGNMENT_TEXT_CLASS[inst.alignment_posture]}>
                      {readable(inst.alignment_posture)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {readable(inst.strategic_objective)}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[11px] tabular-nums text-slate-800">
                    {Math.round(inst.capability_share * 100)}% ·{" "}
                    {inst.autonomy_level.toFixed(2)} · y{inst.emergence_year}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
