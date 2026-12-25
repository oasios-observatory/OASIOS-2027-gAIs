import { languages, packs } from "./discovery.ts";

export interface AtlasRowInput {
  d: { id: string; title: string; source_name?: string };
  lang: string;
  event: string;
  date: string;
  topics: number[];
  priority: number;
}

export interface LanguageMeta {
  code: string;
  name: string;
  region: string;
  /** Approximate visual hub coordinates [lon, lat] — NEVER treated as document country. */
  hub: [number, number];
}

export const LANGUAGE_META: Record<string, LanguageMeta> = {
  en: { code: "en", name: "English", region: "Global / North America & Europe", hub: [-98, 39] },
  zh: { code: "zh", name: "Chinese", region: "East Asia", hub: [113, 32] },
  ja: { code: "ja", name: "Japanese", region: "East Asia", hub: [138.3, 36.2] },
  ko: { code: "ko", name: "Korean", region: "East Asia", hub: [127.8, 36.5] },
  ru: { code: "ru", name: "Russian", region: "Eastern Europe & Eurasia", hub: [55, 57] },
  de: { code: "de", name: "German", region: "Central Europe", hub: [10.4, 51.2] },
  fr: { code: "fr", name: "French", region: "Western Europe & Francophone", hub: [2.2, 46.6] },
  es: { code: "es", name: "Spanish", region: "Europe & Latin America", hub: [-3.7, 40.4] },
  ar: { code: "ar", name: "Arabic", region: "MENA", hub: [44, 24] },
  hi: { code: "hi", name: "Hindi", region: "South Asia", hub: [78.9, 21.5] },
  pt: { code: "pt", name: "Portuguese", region: "Europe & South America", hub: [-47.9, -14.2] },
  sr: { code: "sr", name: "Serbian", region: "Southeast Europe", hub: [20.5, 44.8] },
  pl: { code: "pl", name: "Polish", region: "Central Europe", hub: [19.4, 52.1] },
  it: { code: "it", name: "Italian", region: "Southern Europe", hub: [12.5, 42.8] },
  nl: { code: "nl", name: "Dutch", region: "Western Europe", hub: [5.3, 52.1] },
  tr: { code: "tr", name: "Turkish", region: "Anatolia / MENA", hub: [32.9, 39.9] },
  he: { code: "he", name: "Hebrew", region: "Levant / MENA", hub: [34.8, 31.8] },
  fa: { code: "fa", name: "Persian", region: "Western & Central Asia", hub: [53.7, 32.4] },
  id: { code: "id", name: "Indonesian", region: "Southeast Asia", hub: [113.9, -1.5] },
  vi: { code: "vi", name: "Vietnamese", region: "Southeast Asia", hub: [106.5, 16.0] },
};

export const CONCEPT_LABELS: Array<{ index: number; path: string; shortLabel: string }> = packs.map(
  (p, index) => {
    const raw = p[1].split("|")[0];
    const shortLabel = raw.charAt(0).toUpperCase() + raw.slice(1);
    return { index, path: p[0], shortLabel };
  },
);

const COUNTRY_ALIASES: Record<string, string> = {
  us: "United States of America",
  usa: "United States of America",
  "u.s.": "United States of America",
  "u.s.a.": "United States of America",
  "united states": "United States of America",
  america: "United States of America",
  uk: "United Kingdom",
  "u.k.": "United Kingdom",
  britain: "United Kingdom",
  "great britain": "United Kingdom",
  england: "United Kingdom",
  scotland: "United Kingdom",
  prc: "China",
  "people's republic of china": "China",
  "republic of china": "Taiwan",
  roc: "Taiwan",
  "russian federation": "Russia",
  "republic of korea": "South Korea",
  korea: "South Korea",
  dprk: "North Korea",
  "democratic people's republic of korea": "North Korea",
  uae: "United Arab Emirates",
  "czech republic": "Czechia",
  holland: "Netherlands",
  "the netherlands": "Netherlands",
  türkiye: "Turkey",
  turkiye: "Turkey",
  "viet nam": "Vietnam",
  "islamic republic of iran": "Iran",
  brasil: "Brazil",
  deutschland: "Germany",
  españa: "Spain",
  espana: "Spain",
  italia: "Italy",
  日本: "Japan",
  中国: "China",
  россия: "Russia",
  한국: "South Korea",
};

/**
 * Normalize a free-text country entry to a canonical world-atlas country name when possible.
 * Returns null if blank.
 */
export function normalizeCountryName(raw: string | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  const key = trimmed.toLowerCase().replace(/\s+/g, " ");
  if (COUNTRY_ALIASES[key]) return COUNTRY_ALIASES[key];
  return trimmed
    .split(/\s+/)
    .map((part) => (part.length <= 2 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)))
    .join(" ");
}

export function getLanguageMeta(code: string): LanguageMeta {
  const lc = (code || "").toLowerCase();
  if (LANGUAGE_META[lc]) return LANGUAGE_META[lc];
  return {
    code: code || "unknown",
    name: code ? code.toUpperCase() : "Unknown",
    region: "Unmapped language",
    hub: [0, 8],
  };
}

export interface AtlasLanguageStat {
  code: string;
  name: string;
  region: string;
  hub: [number, number];
  docs: number;
  events: number;
  verifiedCountryDocs: number;
  earliestDate: string | null;
  conceptCounts: Array<{ conceptIndex: number; label: string; count: number }>;
}

export interface AtlasCountryStat {
  name: string;
  canonicalKey: string;
  docs: number;
  events: number;
  languages: string[];
  earliestDate: string | null;
}

export interface AtlasConceptLink {
  lang: string;
  conceptIndex: number;
  conceptLabel: string;
  count: number;
}

export interface EventDiffusion {
  eventKey: string;
  sampleTitle: string;
  spanDays: number;
  observations: Array<{ lang: string; date: string; title: string; docId: string }>;
}

export interface AtlasSummary {
  totalDocs: number;
  totalEvents: number;
  verifiedCountryDocs: number;
  unknownCountryDocs: number;
  observedLanguages: AtlasLanguageStat[];
  missingConfiguredLanguages: LanguageMeta[];
  countries: AtlasCountryStat[];
  links: AtlasConceptLink[];
  diffusions: EventDiffusion[];
  stageCounts: Record<string, number>;
}

export function buildAtlasSummary(
  rows: AtlasRowInput[],
  notes: Record<string, Record<string, string>>,
): AtlasSummary {
  const langMap = new Map<
    string,
    {
      docs: number;
      events: Set<string>;
      verifiedCountryDocs: number;
      earliestDate: string | null;
      concepts: Map<number, number>;
    }
  >();

  const countryMap = new Map<
    string,
    {
      displayName: string;
      docs: number;
      events: Set<string>;
      languages: Set<string>;
      earliestDate: string | null;
    }
  >();

  const eventLangMap = new Map<
    string,
    {
      sampleTitle: string;
      byLang: Map<string, { date: string; title: string; docId: string }>;
    }
  >();

  const stageCounts: Record<string, number> = {};
  let verifiedCountryDocs = 0;
  let unknownCountryDocs = 0;
  const allEvents = new Set<string>();

  for (const r of rows) {
    allEvents.add(r.event);
    const note = notes[r.d.id] ?? {};
    const stage = note.stage || "Collected";
    stageCounts[stage] = (stageCounts[stage] ?? 0) + 1;

    const normalizedCountry = normalizeCountryName(note.country);
    if (normalizedCountry) {
      verifiedCountryDocs += 1;
      const cKey = normalizedCountry.toLowerCase();
      const cEntry = countryMap.get(cKey) ?? {
        displayName: normalizedCountry,
        docs: 0,
        events: new Set<string>(),
        languages: new Set<string>(),
        earliestDate: null,
      };
      cEntry.docs += 1;
      cEntry.events.add(r.event);
      cEntry.languages.add(r.lang);
      const day = r.date?.slice(0, 10) || null;
      if (day && (!cEntry.earliestDate || day < cEntry.earliestDate)) cEntry.earliestDate = day;
      countryMap.set(cKey, cEntry);
    } else {
      unknownCountryDocs += 1;
    }

    const lEntry = langMap.get(r.lang) ?? {
      docs: 0,
      events: new Set<string>(),
      verifiedCountryDocs: 0,
      earliestDate: null,
      concepts: new Map<number, number>(),
    };
    lEntry.docs += 1;
    lEntry.events.add(r.event);
    if (normalizedCountry) lEntry.verifiedCountryDocs += 1;
    const day = r.date?.slice(0, 10) || null;
    if (day && (!lEntry.earliestDate || day < lEntry.earliestDate)) lEntry.earliestDate = day;
    for (const ci of r.topics) {
      lEntry.concepts.set(ci, (lEntry.concepts.get(ci) ?? 0) + 1);
    }
    langMap.set(r.lang, lEntry);

    if (day) {
      const evEntry = eventLangMap.get(r.event) ?? {
        sampleTitle: r.d.title,
        byLang: new Map(),
      };
      const prev = evEntry.byLang.get(r.lang);
      if (!prev || day < prev.date) {
        evEntry.byLang.set(r.lang, { date: day, title: r.d.title, docId: r.d.id });
      }
      eventLangMap.set(r.event, evEntry);
    }
  }

  const observedLanguages: AtlasLanguageStat[] = [...langMap.entries()]
    .map(([code, entry]) => {
      const meta = getLanguageMeta(code);
      const conceptCounts = [...entry.concepts.entries()]
        .map(([conceptIndex, count]) => ({
          conceptIndex,
          label: CONCEPT_LABELS[conceptIndex]?.shortLabel ?? `Concept ${conceptIndex}`,
          count,
        }))
        .sort((a, b) => b.count - a.count);
      return {
        code,
        name: meta.name,
        region: meta.region,
        hub: meta.hub,
        docs: entry.docs,
        events: entry.events.size,
        verifiedCountryDocs: entry.verifiedCountryDocs,
        earliestDate: entry.earliestDate,
        conceptCounts,
      };
    })
    .sort((a, b) => b.docs - a.docs || a.code.localeCompare(b.code));

  const observedSet = new Set(observedLanguages.map((l) => l.code));
  const missingConfiguredLanguages = languages
    .filter((code) => !observedSet.has(code))
    .map((code) => getLanguageMeta(code));

  const countries: AtlasCountryStat[] = [...countryMap.entries()]
    .map(([canonicalKey, entry]) => ({
      name: entry.displayName,
      canonicalKey,
      docs: entry.docs,
      events: entry.events.size,
      languages: [...entry.languages].sort(),
      earliestDate: entry.earliestDate,
    }))
    .sort((a, b) => b.docs - a.docs || a.name.localeCompare(b.name));

  const links: AtlasConceptLink[] = [];
  for (const ls of observedLanguages) {
    for (const c of ls.conceptCounts) {
      links.push({
        lang: ls.code,
        conceptIndex: c.conceptIndex,
        conceptLabel: c.label,
        count: c.count,
      });
    }
  }

  const diffusions: EventDiffusion[] = [];
  for (const [eventKey, entry] of eventLangMap.entries()) {
    if (entry.byLang.size < 2) continue;
    const observations = [...entry.byLang.entries()]
      .map(([lang, info]) => ({ lang, ...info }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.lang.localeCompare(b.lang));
    const firstMs = Date.parse(observations[0].date);
    const lastMs = Date.parse(observations[observations.length - 1].date);
    const spanDays = Number.isFinite(firstMs) && Number.isFinite(lastMs)
      ? Math.max(0, Math.round((lastMs - firstMs) / 86400000))
      : 0;
    diffusions.push({
      eventKey,
      sampleTitle: entry.sampleTitle,
      spanDays,
      observations,
    });
  }
  diffusions.sort((a, b) => b.observations.length - a.observations.length || a.spanDays - b.spanDays);

  return {
    totalDocs: rows.length,
    totalEvents: allEvents.size,
    verifiedCountryDocs,
    unknownCountryDocs,
    observedLanguages,
    missingConfiguredLanguages,
    countries,
    links,
    diffusions,
    stageCounts,
  };
}

/**
 * Simple equirectangular projection tuned to crop Antarctica cleanly for world atlas display.
 * ViewBox coordinates: width=900, height=400 covering lat [-58, +84], lon [-180, +180].
 */
export const MAP_WIDTH = 900;
export const MAP_HEIGHT = 400;
const MIN_LAT = -58;
const MAX_LAT = 84;

export function projectLonLat(lon: number, lat: number): [number, number] {
  const clampedLat = Math.max(MIN_LAT, Math.min(MAX_LAT, lat));
  const x = ((lon + 180) / 360) * MAP_WIDTH;
  const y = ((MAX_LAT - clampedLat) / (MAX_LAT - MIN_LAT)) * MAP_HEIGHT;
  return [x, y];
}

type Position = [number, number];
type Ring = Position[];

function ringToPath(ring: Ring): string {
  if (ring.length === 0) return "";
  let d = "";
  let prevLon: number | null = null;
  for (let i = 0; i < ring.length; i++) {
    const [lon, lat] = ring[i];
    const [x, y] = projectLonLat(lon, lat);
    // Avoid drawing horizontal streaks across the antimeridian
    const jumped = prevLon !== null && Math.abs(lon - prevLon) > 180;
    d += i === 0 || jumped ? `M${x.toFixed(1)},${y.toFixed(1)}` : `L${x.toFixed(1)},${y.toFixed(1)}`;
    prevLon = lon;
  }
  return d + "Z";
}

export function geometryToSvgPath(geometry: { type: string; coordinates: unknown } | null): string {
  if (!geometry) return "";
  if (geometry.type === "Polygon") {
    const rings = geometry.coordinates as Ring[];
    return rings.map(ringToPath).join(" ");
  }
  if (geometry.type === "MultiPolygon") {
    const polys = geometry.coordinates as Ring[][];
    return polys.map((rings) => rings.map(ringToPath).join(" ")).join(" ");
  }
  return "";
}
