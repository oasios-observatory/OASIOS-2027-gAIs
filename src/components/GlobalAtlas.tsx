import { useMemo, useState } from "react";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import countriesTopology from "world-atlas/countries-110m.json";
import {
  CONCEPT_LABELS,
  MAP_HEIGHT,
  MAP_WIDTH,
  buildAtlasSummary,
  geometryToSvgPath,
  projectLonLat,
  type AtlasCountryStat,
  type AtlasLanguageStat,
  type AtlasRowInput,
} from "../utils/atlas";

type MapLayer = "both" | "languages" | "countries";

interface CountryFeatureItem {
  id: string;
  name: string;
  key: string;
  path: string;
}

const WORLD_FEATURES: CountryFeatureItem[] = (() => {
  const topo = countriesTopology as unknown as Topology<{
    countries: GeometryCollection<{ name: string }>;
  }>;
  const fc = feature(topo, topo.objects.countries);
  return fc.features
    .filter((f) => f.properties?.name && f.properties.name !== "Antarctica")
    .map((f, idx) => ({
      id: String(f.id ?? idx),
      name: f.properties.name,
      key: f.properties.name.toLowerCase(),
      path: geometryToSvgPath(f.geometry as { type: string; coordinates: unknown }),
    }));
})();

const KNOWN_WORLD_KEYS = new Set(WORLD_FEATURES.map((f) => f.key));

export function GlobalAtlas({
  rows,
  notes,
  onSelectLanguage,
  onJumpToTab,
}: {
  rows: AtlasRowInput[];
  notes: Record<string, Record<string, string>>;
  onSelectLanguage: (langCode: string) => void;
  onJumpToTab: (tab: string) => void;
}) {
  const [layer, setLayer] = useState<MapLayer>("both");
  const [selectedLang, setSelectedLang] = useState<string | null>(null);
  const [selectedCountryKey, setSelectedCountryKey] = useState<string | null>(null);
  const [selectedConcept, setSelectedConcept] = useState<number | null>(null);
  const [hoveredInfo, setHoveredInfo] = useState<string | null>(null);

  const summary = useMemo(() => buildAtlasSummary(rows, notes), [rows, notes]);

  const countryByKey = useMemo(
    () => new Map(summary.countries.map((c) => [c.canonicalKey, c])),
    [summary.countries],
  );
  const maxCountryDocs = Math.max(1, ...summary.countries.map((c) => c.docs));
  const maxLangDocs = Math.max(1, ...summary.observedLanguages.map((l) => l.docs));
  const maxLinkCount = Math.max(1, ...summary.links.map((l) => l.count));

  const unmatchedCountries = useMemo(
    () => summary.countries.filter((c) => !KNOWN_WORLD_KEYS.has(c.canonicalKey)),
    [summary.countries],
  );

  const activeLang: AtlasLanguageStat | null = selectedLang
    ? summary.observedLanguages.find((l) => l.code === selectedLang) ?? null
    : null;
  const activeCountry: AtlasCountryStat | null = selectedCountryKey
    ? countryByKey.get(selectedCountryKey) ?? null
    : null;

  // Bipartite Language <-> Concept network layout
  const graphLangs = summary.observedLanguages.slice(0, 12);
  const graphHeight = Math.max(250, Math.max(graphLangs.length, CONCEPT_LABELS.length) * 32 + 40);

  const langNodeY = new Map<string, number>();
  graphLangs.forEach((l, i) => {
    const step = (graphHeight - 60) / Math.max(1, graphLangs.length - 1 || 1);
    langNodeY.set(l.code, graphLangs.length === 1 ? graphHeight / 2 : 34 + i * step);
  });

  const conceptNodeY = new Map<number, number>();
  CONCEPT_LABELS.forEach((c, i) => {
    const step = (graphHeight - 60) / Math.max(1, CONCEPT_LABELS.length - 1 || 1);
    conceptNodeY.set(c.index, 34 + i * step);
  });

  const visibleLinks = summary.links.filter((lk) => langNodeY.has(lk.lang));

  return (
    <div className="space-y-5">
      {/* Honest explanation & KPI summary */}
      <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 text-xs text-slate-700">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-3xl space-y-1">
            <h3 className="text-sm font-bold text-[#102a43]">
              How the Global Atlas works
            </h3>
            <p>
              This offline atlas separates <strong>detected language</strong> (computed automatically
              from script &amp; keyword packs across 20 languages, plotted as{" "}
              <span className="font-semibold text-amber-800">dashed amber hub rings</span>) from{" "}
              <strong>analyst-verified country</strong> (only shaded in{" "}
              <span className="font-semibold text-teal-800">solid teal</span> when you enter a{" "}
              <code>country</code> in Search → Review). A document&apos;s language never proves which
              country an event occurred in.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onJumpToTab("Search")}>
              Verify countries in Search →
            </button>
          </div>
        </div>

        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10.5px] text-slate-500">Observed languages</div>
            <div className="font-mono text-base font-bold text-[#102a43]">
              {summary.observedLanguages.length} / {summary.observedLanguages.length + summary.missingConfiguredLanguages.length}
            </div>
            <div className="text-[10.5px] text-slate-500">
              {summary.missingConfiguredLanguages.length} configured with 0 docs
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10.5px] text-slate-500">Analyst-verified countries</div>
            <div className="font-mono text-base font-bold text-teal-800">
              {summary.countries.length}
            </div>
            <div className="text-[10.5px] text-slate-500">
              {summary.verifiedCountryDocs} docs tagged · {summary.unknownCountryDocs} unknown
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10.5px] text-slate-500">Mapped concept links</div>
            <div className="font-mono text-base font-bold text-[#102a43]">{summary.links.length}</div>
            <div className="text-[10.5px] text-slate-500">Across 8 OASIOS research concepts</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10.5px] text-slate-500">Cross-language events</div>
            <div className="font-mono text-base font-bold text-[#102a43]">
              {summary.diffusions.length}
            </div>
            <div className="text-[10.5px] text-slate-500">
              Events seen in 2+ languages
            </div>
          </div>
        </div>
      </div>

      {/* Interactive World Map */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#102a43]">
              World coverage map (offline vector geometry)
            </h3>
            <p className="text-[11px] text-slate-500">
              {hoveredInfo ?? "Click any language hub ring or shaded country to inspect details and filter results."}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(
              [
                ["both", "Both layers"],
                ["languages", "Language hubs"],
                ["countries", "Verified countries"],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setLayer(mode)}
                className={layer === mode ? "!bg-teal-700 !text-white !border-teal-700 font-semibold" : ""}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-200 bg-[#0b2033]">
          <svg
            viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
            className="block h-auto w-full"
            role="img"
            aria-label="Global Atlas world map showing analyst-verified countries and approximate language hub markers"
          >
            {/* Subtle latitude/longitude graticule */}
            <g stroke="#1e3a56" strokeWidth="0.6" strokeDasharray="2 4">
              {[-120, -60, 0, 60, 120].map((lon) => {
                const [x] = projectLonLat(lon, 0);
                return <line key={lon} x1={x} y1={0} x2={x} y2={MAP_HEIGHT} />;
              })}
              {[-30, 0, 30, 60].map((lat) => {
                const [, y] = projectLonLat(0, lat);
                return <line key={lat} x1={0} y1={y} x2={MAP_WIDTH} y2={y} />;
              })}
            </g>

            {/* Real world country polygons */}
            <g>
              {WORLD_FEATURES.map((cf) => {
                const stat = countryByKey.get(cf.key);
                const showCountryFill = layer !== "languages" && Boolean(stat);
                const intensity = stat ? 0.38 + 0.62 * (stat.docs / maxCountryDocs) : 0;
                const isSelected = selectedCountryKey === cf.key;
                const fill = showCountryFill
                  ? `rgba(20, 184, 166, ${intensity.toFixed(2)})`
                  : "#1d3852";
                return (
                  <path
                    key={cf.id}
                    d={cf.path}
                    fill={fill}
                    stroke={isSelected ? "#fde68a" : showCountryFill ? "#5eead4" : "#2f4e6d"}
                    strokeWidth={isSelected ? 1.8 : 0.6}
                    className={stat ? "cursor-pointer transition-opacity hover:opacity-90" : ""}
                    onMouseEnter={() =>
                      setHoveredInfo(
                        stat
                          ? `${cf.name}: ${stat.docs} verified doc(s), ${stat.events} event(s), languages: ${stat.languages.join(", ")}`
                          : `${cf.name}: no analyst-verified documents yet`,
                      )
                    }
                    onMouseLeave={() => setHoveredInfo(null)}
                    onClick={() => {
                      if (!stat) return;
                      setSelectedLang(null);
                      setSelectedCountryKey((prev) => (prev === cf.key ? null : cf.key));
                    }}
                  >
                    <title>
                      {stat
                        ? `${cf.name} — ${stat.docs} verified docs`
                        : `${cf.name} — no verified docs`}
                    </title>
                  </path>
                );
              })}
            </g>

            {/* Approximate language hub bubbles (clearly distinct dashed amber rings) */}
            {layer !== "countries" &&
              summary.observedLanguages.map((ls) => {
                const [cx, cy] = projectLonLat(ls.hub[0], ls.hub[1]);
                const r = 7 + Math.sqrt(ls.docs / maxLangDocs) * 19;
                const isSelected = selectedLang === ls.code;
                return (
                  <g
                    key={ls.code}
                    className="cursor-pointer"
                    onMouseEnter={() =>
                      setHoveredInfo(
                        `${ls.name} (${ls.code}) hub — ${ls.docs} doc(s), ${ls.events} event(s). Approximate language anchor, not document country.`,
                      )
                    }
                    onMouseLeave={() => setHoveredInfo(null)}
                    onClick={() => {
                      setSelectedCountryKey(null);
                      setSelectedLang((prev) => (prev === ls.code ? null : ls.code));
                    }}
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill={isSelected ? "rgba(251, 191, 36, 0.35)" : "rgba(245, 158, 11, 0.18)"}
                      stroke={isSelected ? "#fef08a" : "#fbbf24"}
                      strokeWidth={isSelected ? 2.4 : 1.5}
                      strokeDasharray="4 2"
                    />
                    <circle cx={cx} cy={cy} r={2.2} fill="#fde68a" />
                    <text
                      x={cx}
                      y={cy + 3}
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight="700"
                      fill="#fef3c7"
                      className="pointer-events-none select-none"
                    >
                      {ls.code.toUpperCase()}
                    </text>
                    <title>
                      {`${ls.name} (${ls.code}): ${ls.docs} docs · Language hub (approximate)`}
                    </title>
                  </g>
                );
              })}
          </svg>
        </div>

        {/* Map legend */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-4 rounded-sm border border-teal-400 bg-teal-500/80" />
              Analyst-verified country (solid fill)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-dashed border-amber-500 bg-amber-400/25" />
              Language hub anchor (approximate, not country)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-4 rounded-sm border border-slate-500 bg-[#1d3852]" />
              No verified docs entered
            </span>
          </div>
          {summary.verifiedCountryDocs === 0 && (
            <span className="font-medium text-amber-800">
              All {summary.unknownCountryDocs} docs currently have no country entered—showing language hubs only.
            </span>
          )}
        </div>

        {/* Selection detail drawer */}
        {(activeLang || activeCountry) && (
          <div className="mt-3 rounded-lg border border-teal-200 bg-teal-50/50 p-3 text-xs">
            {activeLang && (
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-bold text-[#102a43]">
                    Language hub: {activeLang.name} ({activeLang.code}) · {activeLang.region}
                  </div>
                  <p className="text-slate-600">
                    {activeLang.docs} document(s) · {activeLang.events} unique event(s) ·{" "}
                    {activeLang.verifiedCountryDocs} with verified country · earliest:{" "}
                    {activeLang.earliestDate ?? "unknown"}
                  </p>
                  {activeLang.conceptCounts.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {activeLang.conceptCounts.slice(0, 6).map((c) => (
                        <span
                          key={c.conceptIndex}
                          className="rounded border border-teal-200 bg-white px-2 py-0.5 text-[10.5px] font-medium text-teal-900"
                        >
                          {c.label}: {c.count}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="!bg-teal-700 !text-white !border-teal-700 !py-1.5 text-xs font-semibold"
                    onClick={() => onSelectLanguage(activeLang.code)}
                  >
                    Filter Search to {activeLang.code} →
                  </button>
                  <button type="button" className="!py-1.5 text-xs" onClick={() => setSelectedLang(null)}>
                    Clear
                  </button>
                </div>
              </div>
            )}
            {activeCountry && (
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-bold text-[#102a43]">
                    Analyst-verified country: {activeCountry.name}
                  </div>
                  <p className="text-slate-600">
                    {activeCountry.docs} document(s) · {activeCountry.events} event(s) · languages:{" "}
                    {activeCountry.languages.join(", ")} · earliest:{" "}
                    {activeCountry.earliestDate ?? "unknown"}
                  </p>
                </div>
                <button
                  type="button"
                  className="!py-1.5 text-xs"
                  onClick={() => setSelectedCountryKey(null)}
                >
                  Clear
                </button>
              </div>
            )}
          </div>
        )}

        {unmatchedCountries.length > 0 && (
          <p className="mt-2 text-[11px] text-amber-800">
            Entered country labels not matched to world map boundaries:{" "}
            {unmatchedCountries.map((c) => `${c.name} (${c.docs})`).join(", ")}. Try standard English
            country names (e.g., &ldquo;United States&rdquo;, &ldquo;United Kingdom&rdquo;, &ldquo;South Korea&rdquo;).
          </p>
        )}
      </div>

      {/* Language <-> Research Concept Network Graph */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#102a43]">
              Language ↔ Concept signal graph
            </h3>
            <p className="text-[11px] text-slate-500">
              Line thickness shows how many collected documents in each language match each of the 8
              OASIOS research concepts. Click a language or concept to highlight its connections.
            </p>
          </div>
          {(selectedLang || selectedConcept !== null) && (
            <button
              type="button"
              className="!py-1 !text-[11px]"
              onClick={() => {
                setSelectedLang(null);
                setSelectedConcept(null);
              }}
            >
              Reset highlight
            </button>
          )}
        </div>

        {visibleLinks.length === 0 ? (
          <p className="rounded-lg bg-slate-50 px-4 py-8 text-center text-xs text-slate-500">
            No documents matched the 8 concept keyword packs under your current filters. Clear the
            search query or collect documents in Watchlists to populate this graph.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 760 ${graphHeight}`}
              className="block h-auto w-full min-w-[600px]"
              role="img"
              aria-label="Bipartite network graph connecting detected languages to OASIOS research concepts"
            >
              <text x="16" y="18" fontSize="10" fontWeight="700" fill="#475569">
                DETECTED LANGUAGES
              </text>
              <text x="545" y="18" fontSize="10" fontWeight="700" fill="#475569">
                OASIOS RESEARCH CONCEPTS
              </text>

              {/* Edges */}
              {visibleLinks.map((lk) => {
                const y1 = langNodeY.get(lk.lang) ?? 0;
                const y2 = conceptNodeY.get(lk.conceptIndex) ?? 0;
                const isActive =
                  (selectedLang === null && selectedConcept === null) ||
                  selectedLang === lk.lang ||
                  selectedConcept === lk.conceptIndex;
                const sw = 1.2 + (lk.count / maxLinkCount) * 7;
                return (
                  <path
                    key={`${lk.lang}-${lk.conceptIndex}`}
                    d={`M 190 ${y1} C 360 ${y1}, 370 ${y2}, 538 ${y2}`}
                    fill="none"
                    stroke={isActive ? "#0d9488" : "#cbd5e1"}
                    strokeWidth={sw}
                    strokeOpacity={isActive ? 0.65 : 0.25}
                  >
                    <title>{`${lk.lang} → ${lk.conceptLabel}: ${lk.count} doc(s)`}</title>
                  </path>
                );
              })}

              {/* Left nodes: Languages */}
              {graphLangs.map((ls) => {
                const y = langNodeY.get(ls.code) ?? 0;
                const isSelected = selectedLang === ls.code;
                return (
                  <g
                    key={ls.code}
                    className="cursor-pointer"
                    onClick={() => setSelectedLang((prev) => (prev === ls.code ? null : ls.code))}
                  >
                    <rect
                      x={12}
                      y={y - 12}
                      width={178}
                      height={24}
                      rx={6}
                      fill={isSelected ? "#102a43" : "#f8fafc"}
                      stroke={isSelected ? "#14b8a6" : "#cbd5e1"}
                      strokeWidth={isSelected ? 2 : 1}
                    />
                    <text
                      x={22}
                      y={y + 4}
                      fontSize="11"
                      fontWeight="600"
                      fill={isSelected ? "#ffffff" : "#102a43"}
                    >
                      {ls.name} ({ls.code})
                    </text>
                    <text
                      x={182}
                      y={y + 4}
                      textAnchor="end"
                      fontSize="10"
                      fontWeight="700"
                      fill={isSelected ? "#5eead4" : "#0f766e"}
                    >
                      {ls.docs}
                    </text>
                  </g>
                );
              })}

              {/* Right nodes: Concepts */}
              {CONCEPT_LABELS.map((c) => {
                const y = conceptNodeY.get(c.index) ?? 0;
                const count = visibleLinks
                  .filter((lk) => lk.conceptIndex === c.index)
                  .reduce((sum, lk) => sum + lk.count, 0);
                const isSelected = selectedConcept === c.index;
                return (
                  <g
                    key={c.index}
                    className="cursor-pointer"
                    onClick={() =>
                      setSelectedConcept((prev) => (prev === c.index ? null : c.index))
                    }
                  >
                    <rect
                      x={538}
                      y={y - 12}
                      width={210}
                      height={24}
                      rx={6}
                      fill={isSelected ? "#0f766e" : count > 0 ? "#f0fdfa" : "#f8fafc"}
                      stroke={isSelected ? "#102a43" : count > 0 ? "#5eead4" : "#e2e8f0"}
                      strokeWidth={isSelected ? 2 : 1}
                    />
                    <text
                      x={548}
                      y={y + 4}
                      fontSize="10.5"
                      fontWeight="600"
                      fill={isSelected ? "#ffffff" : count > 0 ? "#115e59" : "#94a3b8"}
                    >
                      {c.shortLabel}
                    </text>
                    <text
                      x={740}
                      y={y + 4}
                      textAnchor="end"
                      fontSize="10"
                      fontWeight="700"
                      fill={isSelected ? "#ccfbf1" : count > 0 ? "#0f766e" : "#94a3b8"}
                    >
                      {count}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Cross-language diffusion + Coverage table */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-bold text-[#102a43]">
            Language coverage &amp; blind spots
          </h3>
          <p className="mb-3 text-[11px] text-slate-500">
            Earliest collected observation date per language. Click a language to filter Search.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10.5px] text-slate-600">
                <tr>
                  <th className="p-2">Language</th>
                  <th className="p-2">Docs</th>
                  <th className="p-2">Events</th>
                  <th className="p-2">Verified country</th>
                  <th className="p-2">First seen</th>
                  <th className="p-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.observedLanguages.map((ls) => (
                  <tr key={ls.code} className="hover:bg-teal-50/50">
                    <td className="p-2 font-medium text-[#102a43]">
                      {ls.name} <span className="font-mono text-[10px] text-slate-500">({ls.code})</span>
                    </td>
                    <td className="p-2 font-mono">{ls.docs}</td>
                    <td className="p-2 font-mono">{ls.events}</td>
                    <td className="p-2 font-mono">{ls.verifiedCountryDocs}</td>
                    <td className="p-2 font-mono text-[11px] text-slate-600">
                      {ls.earliestDate ?? "—"}
                    </td>
                    <td className="p-2 text-right">
                      <button
                        type="button"
                        className="!px-2 !py-1 !text-[10.5px]"
                        onClick={() => onSelectLanguage(ls.code)}
                      >
                        Filter
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {summary.missingConfiguredLanguages.length > 0 && (
            <div className="mt-3 rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">
              <strong>Coverage gaps (0 collected docs):</strong>{" "}
              {summary.missingConfiguredLanguages.map((m) => `${m.name} (${m.code})`).join(", ")}.
              Collect non-English aliases via <strong>Watchlists</strong> to close these gaps.
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-bold text-[#102a43]">
            Cross-language event diffusion
          </h3>
          <p className="mb-3 text-[11px] text-slate-500">
            Events detected in two or more languages, ordered from earliest to latest observation.
          </p>
          {summary.diffusions.length === 0 ? (
            <div className="rounded-lg bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
              No multi-language events yet. Turn off <strong>Group events</strong> or collect
              matching items in another language via <strong>Watchlists</strong>.
            </div>
          ) : (
            <div className="space-y-2.5">
              {summary.diffusions.slice(0, 8).map((df) => (
                <div key={df.eventKey} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-[#102a43]">{df.sampleTitle}</div>
                    <span className="shrink-0 rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-900">
                      {df.spanDays}d span
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                    {df.observations.map((obs, idx) => (
                      <span key={`${obs.docId}-${idx}`} className="inline-flex items-center gap-1">
                        {idx > 0 && <span className="text-slate-400">→</span>}
                        <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono">
                          <b>{obs.lang}</b> {obs.date}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
