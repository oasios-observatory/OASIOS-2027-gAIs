export const FICTIONAL_REPORT_NAMES_LABEL =
  "Organizations named in this scenario are fictional.";

export const FICTIONAL_YEAR_OFFSET = 12;

export const DEFAULT_SCENARIO_START_YEAR = 2026;

export interface FictionalRoleTemplate {
  role: string;
  abbreviation: string;
  orgType: string;
}

/**
 * Formula: <ABBR> <SCENARIO_START_YEAR - 12> <ORG_TYPE>
 * e.g. with scenario start year 2026: "the regulatory authority" -> "RA 2014 Oversight Commission".
 */
export const FICTIONAL_ROLE_TEMPLATES: ReadonlyArray<FictionalRoleTemplate> =
  Object.freeze([
    { role: "the grid operator", abbreviation: "GO", orgType: "Grid Cooperative" },
    { role: "the chip manufacturer", abbreviation: "CM", orgType: "Chip Works" },
    { role: "the financial institution", abbreviation: "FI", orgType: "Clearing House" },
    { role: "the healthcare provider", abbreviation: "HCP", orgType: "Health Trust" },
    { role: "the regulatory authority", abbreviation: "RA", orgType: "Oversight Commission" },
    { role: "the defense agency", abbreviation: "DA", orgType: "Strategic Directorate" },
    { role: "the logistics operator", abbreviation: "LO", orgType: "Freight Authority" },
    { role: "the infrastructure operator", abbreviation: "IO", orgType: "Relay Network" },
    { role: "the frontier lab", abbreviation: "FL", orgType: "Research Labs" },
    { role: "the multilateral consortium", abbreviation: "MC", orgType: "Standards Accord" },
    { role: "the research institute", abbreviation: "RI", orgType: "Policy Institute" },
    { role: "the unnamed organization", abbreviation: "UO", orgType: "Civic Group" },
  ]);

export function formatFictionalRoleName(
  template: FictionalRoleTemplate,
  scenarioStartYear: number
): string {
  const foundingYear = Math.trunc(scenarioStartYear) - FICTIONAL_YEAR_OFFSET;
  return `${template.abbreviation} ${foundingYear} ${template.orgType}`;
}

export function buildFictionalRoleNameMap(
  scenarioStartYear: number = DEFAULT_SCENARIO_START_YEAR
): Readonly<Record<string, string>> {
  const map: Record<string, string> = {};
  for (const template of FICTIONAL_ROLE_TEMPLATES) {
    map[template.role] = formatFictionalRoleName(template, scenarioStartYear);
  }
  return Object.freeze(map);
}

export const DEFAULT_FICTIONAL_ROLE_NAMES: Readonly<Record<string, string>> =
  buildFictionalRoleNameMap(DEFAULT_SCENARIO_START_YEAR);

export const FICTIONAL_REPORT_ROLE_ENTRIES: ReadonlyArray<{
  role: string;
  abbreviation: string;
  orgType: string;
  formula: string;
  fictionalName: string;
}> = Object.freeze(
  FICTIONAL_ROLE_TEMPLATES.map((template) => ({
    role: template.role,
    abbreviation: template.abbreviation,
    orgType: template.orgType,
    formula: `${template.abbreviation} [start-${FICTIONAL_YEAR_OFFSET}] ${template.orgType}`,
    fictionalName: formatFictionalRoleName(template, DEFAULT_SCENARIO_START_YEAR),
  }))
);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildRoleEntries(
  roleMap: Readonly<Record<string, string>>
): Array<[RegExp, string]> {
  return Object.entries(roleMap)
    .filter(([role, name]) => role.trim().length > 0 && name.trim().length > 0)
    .sort((a, b) => b[0].length - a[0].length)
    .map(([role, name]) => [
      new RegExp(`\\b${escapeRegExp(role)}\\b`, "gi"),
      name,
    ]);
}

export function applyFictionalNamesToText(
  text: string,
  roleMap: Readonly<Record<string, string>> = DEFAULT_FICTIONAL_ROLE_NAMES
): string {
  if (!text) return text;
  let result = text;
  for (const [pattern, fictionalName] of buildRoleEntries(roleMap)) {
    result = result.replace(pattern, fictionalName);
  }
  return result;
}

interface ReportScenarioTextFields {
  title?: string;
  executive_summary?: string;
  narrative_arcs?: {
    catalyst?: string;
    acceleration?: string;
    inflection_point?: string;
    stabilization?: string;
  };
  implications?: {
    economic?: string;
    geopolitical?: string;
    societal?: string;
    alignment?: string;
  };
  wildcards?: string[];
}

export interface ScenarioLikeForReport {
  title?: string;
  summary?: string;
  narrative?: string;
  created_at?: string;
  assembled_data?: {
    scenario?: ReportScenarioTextFields;
    trajectory?: {
      start_year?: number;
    };
  };
}

export function resolveScenarioStartYear(
  scenario: ScenarioLikeForReport,
  fallbackYear: number = DEFAULT_SCENARIO_START_YEAR
): number {
  const trajYear = scenario.assembled_data?.trajectory?.start_year;
  if (typeof trajYear === "number" && Number.isFinite(trajYear) && trajYear >= 1000) {
    return Math.trunc(trajYear);
  }
  if (typeof scenario.created_at === "string") {
    const match = /^(\d{4})/.exec(scenario.created_at.trim());
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed >= 1000) {
        return parsed;
      }
    }
  }
  return Math.trunc(fallbackYear);
}

/**
 * Returns a cloned copy of a scenario for report rendering/export only,
 * replacing approved descriptive roles with fictional organization names derived from:
 *   <ABBR> <SCENARIO_START_YEAR - 12> <ORG_TYPE>
 * Never mutates the input object or touches stored text, validation, or comparisons.
 */
export function applyFictionalNamesToScenario<T extends ScenarioLikeForReport>(
  scenario: T,
  roleMap?: Readonly<Record<string, string>>
): T {
  const resolvedRoleMap =
    roleMap ?? buildFictionalRoleNameMap(resolveScenarioStartYear(scenario));

  const mapStr = (v: unknown) =>
    typeof v === "string" ? applyFictionalNamesToText(v, resolvedRoleMap) : v;

  const origAssembled = scenario.assembled_data;
  const origScenarioPayload = origAssembled?.scenario;

  const clonedScenarioPayload = origScenarioPayload
    ? {
        ...origScenarioPayload,
        title: mapStr(origScenarioPayload.title) as string | undefined,
        executive_summary: mapStr(origScenarioPayload.executive_summary) as
          | string
          | undefined,
        narrative_arcs: origScenarioPayload.narrative_arcs
          ? {
              ...origScenarioPayload.narrative_arcs,
              catalyst: mapStr(
                origScenarioPayload.narrative_arcs.catalyst
              ) as string | undefined,
              acceleration: mapStr(
                origScenarioPayload.narrative_arcs.acceleration
              ) as string | undefined,
              inflection_point: mapStr(
                origScenarioPayload.narrative_arcs.inflection_point
              ) as string | undefined,
              stabilization: mapStr(
                origScenarioPayload.narrative_arcs.stabilization
              ) as string | undefined,
            }
          : origScenarioPayload.narrative_arcs,
        implications: origScenarioPayload.implications
          ? {
              ...origScenarioPayload.implications,
              economic: mapStr(origScenarioPayload.implications.economic) as
                | string
                | undefined,
              geopolitical: mapStr(
                origScenarioPayload.implications.geopolitical
              ) as string | undefined,
              societal: mapStr(origScenarioPayload.implications.societal) as
                | string
                | undefined,
              alignment: mapStr(origScenarioPayload.implications.alignment) as
                | string
                | undefined,
            }
          : origScenarioPayload.implications,
        wildcards: Array.isArray(origScenarioPayload.wildcards)
          ? origScenarioPayload.wildcards.map((wc) =>
              typeof wc === "string"
                ? applyFictionalNamesToText(wc, resolvedRoleMap)
                : wc
            )
          : origScenarioPayload.wildcards,
      }
    : origScenarioPayload;

  return {
    ...scenario,
    title: mapStr(scenario.title) as string | undefined,
    ...(typeof scenario.summary === "string"
      ? { summary: applyFictionalNamesToText(scenario.summary, resolvedRoleMap) }
      : {}),
    ...(typeof scenario.narrative === "string"
      ? { narrative: applyFictionalNamesToText(scenario.narrative, resolvedRoleMap) }
      : {}),
    assembled_data: origAssembled
      ? {
          ...origAssembled,
          scenario: clonedScenarioPayload,
        }
      : origAssembled,
  } as T;
}

export function applyFictionalNamesToScenarios<T extends ScenarioLikeForReport>(
  scenarios: readonly T[],
  enabled = false,
  roleMap?: Readonly<Record<string, string>>
): T[] {
  if (!enabled) return [...scenarios];
  return scenarios.map((sc) => applyFictionalNamesToScenario(sc, roleMap));
}
