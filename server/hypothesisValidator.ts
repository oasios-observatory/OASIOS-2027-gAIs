import { classifyEvidenceRecordEligibility } from "./dvlEvidenceEligibility.ts";
import { jaccardSimilarity, tokenizeTitle } from "./eventDeduplicator.ts";
import { matchesHypothesisTargetWeek } from "./hypothesisTiming.ts";
import type {
  HypothesisComparator,
  HypothesisEvidenceSource,
  HypothesisRecord,
  HypothesisSourceKind,
  HypothesisTargetWindow,
} from "./hypothesisStore.ts";

export const DUPLICATE_JACCARD_THRESHOLD = 0.8;
export const MIN_RESOLUTION_RULE_CHARS = 20;

export type HypothesisRejectReason =
  | "structural"
  | "vague"
  | "invalid_citation"
  | "duplicate"
  | "look_ahead";

export interface SignalCitationMeta {
  data_origin?: string;
  oasios_generated?: boolean;
  origin?: string;
  source_url?: string | null;
  source_name?: string;
  ontology_status?: string;
  review_status?: string;
  source_review_status?: string;
  collection_method?: string;
  feed_id?: string;
  in_snapshot?: boolean;
}

export function checkSignalCitationEligibility(
  id: string,
  meta: SignalCitationMeta | undefined,
): string | null {
  if (!meta) return `Cited signal "${id}" does not exist in snapshot.`;
  if (meta.in_snapshot === false) {
    return `Cited signal "${id}" is not included in the frozen trigger snapshot.`;
  }
  const decision = classifyEvidenceRecordEligibility(
    {
      data_origin: meta.data_origin,
      source_url: meta.source_url,
      source_name: meta.source_name,
      ontology_status: meta.ontology_status,
      metadata: {
        oasios_generated: meta.oasios_generated,
        origin: meta.origin,
        review_status: meta.review_status,
        source_review_status: meta.source_review_status,
        collection_method: meta.collection_method,
        feed_id: meta.feed_id,
      },
    },
    { requireSourceUrl: false },
  );
  if (decision === "eligible") return null;
  if (decision === "illustrative_seed") {
    return `Cited signal "${id}" is an illustrative_seed record.`;
  }
  if (decision === "generated") {
    return `Cited signal "${id}" is an OASIOS-generated artifact.`;
  }
  return `Cited signal "${id}" is ineligible (${decision}).`;
}

export interface HypothesisCandidateDraft {
  statement: string;
  source_kind: HypothesisSourceKind;
  metric: string;
  comparator: HypothesisComparator;
  threshold: number | [number, number];
  target_window: HypothesisTargetWindow;
  evidence_source: HypothesisEvidenceSource;
  resolution_rule: string;
  cited_signal_ids: string[];
  historical_base_rate: number | null;
  data_origin: "inference_hypothesis";
}

export interface HypothesisValidationResult {
  valid: boolean;
  reason_codes: HypothesisRejectReason[];
  errors: string[];
  normalized_key: string;
}

const VAGUE_PATTERNS: RegExp[] = [
  /\bmay significantly\b/i,
  /\bmight grow\b/i,
  /\blikely to see\b/i,
  /\bcould noticeably\b/i,
  /\bprobably more\b/i,
  /\btbd\b/i,
  /\bvarious\b/i,
  /\bpotentially substantial\b/i,
  /\bsome increase\b/i,
  /\bnoticeably higher\b/i,
];

const RESOLUTION_ANCHOR_RE = /(\d|>=|<=|>|<|between|snapshot|portal|pdf|doi|url|https?:\/\/|by_category|eligible_event_count|topic_match_count)/i;

const VALID_SOURCE_KINDS = new Set<string>(["category", "approved_topic", "unusual_change"]);
const VALID_COMPARATORS = new Set<string>([">", ">=", "<", "<=", "between"]);
const VALID_EVIDENCE_SOURCES = new Set<string>(["internal_snapshot", "external_primary_source"]);

export function computeNormalizedHypothesisKey(input: {
  metric: string;
  isoWeek: string;
  comparator: string;
  threshold: number | [number, number];
}): string {
  const threshStr = Array.isArray(input.threshold)
    ? `[${input.threshold[0]},${input.threshold[1]}]`
    : String(input.threshold);
  return `${input.metric.trim().toLowerCase()}|${input.isoWeek.trim().toUpperCase()}|${input.comparator.trim()}|${threshStr}`;
}

export function validateHypothesisCandidate(
  candidate: HypothesisCandidateDraft,
  context: {
    existingHypotheses?: HypothesisRecord[];
    excludeHypothesisId?: string | null;
    knownSignalMeta?: Map<string, SignalCitationMeta>;
    recordedAt?: string;
    duplicateJaccardThreshold?: number;
  } = {}
): HypothesisValidationResult {
  const reasons = new Set<HypothesisRejectReason>();
  const errors: string[] = [];
  const dupThreshold = context.duplicateJaccardThreshold ?? DUPLICATE_JACCARD_THRESHOLD;

  // 1. Structural completeness
  if (!candidate.statement || typeof candidate.statement !== "string" || !candidate.statement.trim()) {
    reasons.add("structural");
    errors.push("Missing statement.");
  }
  if (!VALID_SOURCE_KINDS.has(candidate.source_kind)) {
    reasons.add("structural");
    errors.push(`Invalid source_kind "${String(candidate.source_kind)}".`);
  }
  if (!candidate.metric || typeof candidate.metric !== "string" || !candidate.metric.trim()) {
    reasons.add("structural");
    errors.push("Missing metric.");
  }
  if (!VALID_COMPARATORS.has(candidate.comparator)) {
    reasons.add("structural");
    errors.push(`Invalid comparator "${String(candidate.comparator)}".`);
  }
  if (candidate.data_origin !== "inference_hypothesis") {
    reasons.add("structural");
    errors.push('data_origin must be "inference_hypothesis".');
  }
  if (!VALID_EVIDENCE_SOURCES.has(candidate.evidence_source)) {
    reasons.add("structural");
    errors.push(`Invalid evidence_source "${String(candidate.evidence_source)}".`);
  }
  if (candidate.comparator === "between") {
    if (
      !Array.isArray(candidate.threshold) ||
      candidate.threshold.length !== 2 ||
      !Number.isFinite(candidate.threshold[0]) ||
      !Number.isFinite(candidate.threshold[1]) ||
      candidate.threshold[0] > candidate.threshold[1]
    ) {
      reasons.add("structural");
      errors.push('comparator "between" requires finite [lower, upper] threshold with lower <= upper.');
    }
  } else if (typeof candidate.threshold !== "number" || !Number.isFinite(candidate.threshold)) {
    reasons.add("structural");
    errors.push("threshold must be a finite number for non-range comparators.");
  }
  if (
    candidate.historical_base_rate !== null &&
    (typeof candidate.historical_base_rate !== "number" || !Number.isFinite(candidate.historical_base_rate))
  ) {
    reasons.add("structural");
    errors.push("historical_base_rate must be a finite number or explicit null.");
  }

  const tw = candidate.target_window;
  const startMs = tw ? Date.parse(tw.window_start) : NaN;
  if (!tw || !matchesHypothesisTargetWeek(tw)) {
    reasons.add("structural");
    errors.push("Target window must match the ISO week and UTC boundaries.");
  }

  // 2. Look-ahead check
  if (context.recordedAt && Number.isFinite(startMs)) {
    const recMs = Date.parse(context.recordedAt);
    if (Number.isFinite(recMs) && recMs >= startMs) {
      reasons.add("look_ahead");
      errors.push("recorded_at must strictly precede target_window.window_start.");
    }
  }

  // 3. Vagueness check
  const stmt = (candidate.statement ?? "").trim();
  const rule = (candidate.resolution_rule ?? "").trim();
  const vagueMatch = VAGUE_PATTERNS.find((re) => re.test(stmt));
  if (vagueMatch) {
    reasons.add("vague");
    errors.push(`Statement contains unanchored hedge phrase matching ${vagueMatch.toString()}.`);
  }
  if (rule.length < MIN_RESOLUTION_RULE_CHARS || !RESOLUTION_ANCHOR_RE.test(rule)) {
    reasons.add("vague");
    errors.push(
      `resolution_rule must be >= ${MIN_RESOLUTION_RULE_CHARS} chars with a concrete measurement/source anchor.`
    );
  }

  // 4. Citation check
  const cited = Array.isArray(candidate.cited_signal_ids)
    ? candidate.cited_signal_ids.filter((id) => typeof id === "string" && id.trim().length > 0)
    : [];
  if (cited.length === 0) {
    reasons.add("invalid_citation");
    errors.push("At least 1 verified cited_signal_id is required.");
  } else if (context.knownSignalMeta) {
    for (const id of cited) {
      const error = checkSignalCitationEligibility(id, context.knownSignalMeta.get(id));
      if (error) {
        reasons.add("invalid_citation");
        errors.push(error);
      }
    }
  }

  // 5. Duplicate check
  const normalizedKey = computeNormalizedHypothesisKey({
    metric: candidate.metric ?? "",
    isoWeek: tw?.iso_week ?? "",
    comparator: candidate.comparator ?? "",
    threshold: candidate.threshold,
  });

  if (context.existingHypotheses && tw?.iso_week) {
    const candTokens = tokenizeTitle(stmt);
    for (const existing of context.existingHypotheses) {
      if (context.excludeHypothesisId && existing.hypothesis_id === context.excludeHypothesisId) {
        continue;
      }
      if (existing.target_window.iso_week !== tw.iso_week) continue;
      if (existing.status === "auto_rejected") continue;

      const existingKey = computeNormalizedHypothesisKey({
        metric: existing.metric,
        isoWeek: existing.target_window.iso_week,
        comparator: existing.comparator,
        threshold: existing.threshold,
      });
      if (existingKey === normalizedKey) {
        reasons.add("duplicate");
        errors.push(`Exact duplicate key matches existing hypothesis "${existing.hypothesis_id}".`);
        break;
      }
      const sim = jaccardSimilarity(candTokens, tokenizeTitle(existing.statement));
      if (sim >= dupThreshold) {
        reasons.add("duplicate");
        errors.push(
          `Statement near-duplicate (Jaccard ${sim.toFixed(2)} >= ${dupThreshold}) of "${existing.hypothesis_id}".`
        );
        break;
      }
    }
  }

  return {
    valid: reasons.size === 0,
    reason_codes: [...reasons],
    errors,
    normalized_key: normalizedKey,
  };
}
