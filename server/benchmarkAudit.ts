import { evaluateBenchmark, type BenchmarkRow } from "../src/utils/discoveryBenchmark.ts";
import { languages } from "../src/utils/discovery.ts";
import { SeededRandom } from "./prng.ts";
import { fingerprint } from "./researchIntegrity.ts";

const target = 80;
const replicates = 1000;
const seed = 940;
const metricNames = ["precision", "recall", "f1"] as const;
const languageIndex = new Map(languages.map((language, index) => [language, index]));
const normal = (value: string) =>
  value.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
const ratio = (numerator: number, denominator: number) =>
  denominator ? numerator / denominator : null;

function coverage(rows: BenchmarkRow[]) {
  const positive = rows.filter((row) => row.relevant).length;
  const paired = rows.filter((row) => row.reviews?.length === 2 &&
    new Set(row.reviews.map(({ reviewer }) => normal(reviewer))).size === 2).length;
  return {
    rows: rows.length,
    documents: new Set(rows.map((row) => normal(row.text))).size,
    events: new Set(rows.map((row) => normal(row.event))).size,
    sources: new Set(rows.map((row) => normal(row.source))).size,
    positive,
    negative: rows.length - positive,
    paired,
    paired_fraction: ratio(paired, rows.length),
  };
}

function splitOverlap(rows: BenchmarkRow[], field: "event" | "text" | "source") {
  const development = new Set(
    rows.filter((row) => row.split === "development").map((row) => normal(row[field])),
  );
  const heldout = new Set(
    rows.filter((row) => row.split === "heldout").map((row) => normal(row[field])),
  );
  return [...development].filter((value) => heldout.has(value)).length;
}

function rates(tp: number, fp: number, fn: number) {
  return [ratio(tp, tp + fp), ratio(tp, tp + fn), ratio(2 * tp, 2 * tp + fp + fn)];
}

function retrievalMetrics(counts: Int32Array) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  const sums = [0, 0, 0];
  const defined = [0, 0, 0];
  for (let offset = 0; offset < counts.length; offset += 3) {
    tp += counts[offset];
    fp += counts[offset + 1];
    fn += counts[offset + 2];
    rates(counts[offset], counts[offset + 1], counts[offset + 2]).forEach((rate, index) => {
      if (rate === null) return;
      sums[index] += rate;
      defined[index]++;
    });
  }
  return [...rates(tp, fp, fn), ...sums.map((sum, index) => ratio(sum, defined[index]))];
}

function estimateRetrieval(rows: BenchmarkRow[], evaluation: ReturnType<typeof evaluateBenchmark>) {
  const errors = new Map(evaluation.retrieval_errors.map(({ id, error }) => [id, error]));
  const events = new Map<string, number[]>();
  const totals = new Int32Array(languages.length * 3);

  for (const row of rows) {
    const event = normal(row.event);
    const entries = events.get(event) ?? [];
    events.set(event, entries);
    const error = errors.get(row.id);
    if (!row.relevant && !error) continue;
    const offset = languageIndex.get(row.language)! * 3;
    const index = offset + (error === "false_positive" ? 1 : error === "false_negative" ? 2 : 0);
    totals[index]++;
    entries.push(index);
  }

  const estimates = retrievalMetrics(totals);
  const samples: number[][] = estimates.map(() => []);
  const groups = [...events.keys()].sort().map((event) => events.get(event)!);
  if (groups.length >= 2) {
    const random = new SeededRandom(seed);
    for (let sample = 0; sample < replicates; sample++) {
      const counts = new Int32Array(totals.length);
      for (let draw = 0; draw < groups.length; draw++) {
        for (const index of random.choice(groups)) counts[index]++;
      }
      retrievalMetrics(counts).forEach((value, index) => {
        if (value !== null) samples[index].push(value);
      });
    }
  }

  function metrics(offset: number) {
    return Object.fromEntries(metricNames.map((name, index) => {
      const values = samples[index + offset].sort((a, b) => a - b);
      const estimate = estimates[index + offset];
      return [name, {
        estimate,
        interval_95: estimate !== null && values.length >= replicates * 0.95 ? {
          lower: values[Math.floor((values.length - 1) * 0.025)],
          upper: values[Math.ceil((values.length - 1) * 0.975)],
        } : null,
        defined_resamples: values.length,
      }];
    }));
  }

  return { micro: metrics(0), macro: metrics(metricNames.length) };
}

export function auditBenchmark(input: unknown, { includeHeldout = false } = {}) {
  const rows = input as BenchmarkRow[];
  // Validates all rows, including the split not selected for scoring.
  const firstSplit = Array.isArray(input) && rows.some((row) => row?.split === "development")
    ? "development" : rows?.[0]?.split;
  if (firstSplit === "heldout" && !includeHeldout) {
    throw Error("Held-out-only data requires --heldout to run this audit");
  }
  const first = evaluateBenchmark(input, firstSplit);
  const independence = {
    shared_events: splitOverlap(rows, "event"),
    shared_normalized_documents: splitOverlap(rows, "text"),
    shared_source_labels: splitOverlap(rows, "source"),
  };

  const byLanguage = Object.fromEntries(languages.map((language) => {
    const subset = rows.filter((row) => row.language === language);
    const actual = coverage(subset);
    return [language, {
      ...actual,
      documents_needed: Math.max(target - actual.documents, 0),
      development: coverage(subset.filter((row) => row.split === "development")),
      heldout: coverage(subset.filter((row) => row.split === "heldout")),
    }] as const;
  }));

  function reportSplit(split: BenchmarkRow["split"]) {
    const subset = rows.filter((row) => row.split === split);
    const splitCoverage = coverage(subset);
    if (!subset.length || (split === "heldout" && !includeHeldout)) {
      return { coverage: splitCoverage, scores: null };
    }
    const evaluation = first.split === split ? first : evaluateBenchmark(rows, split);
    const { retrieval_errors, ...scores } = evaluation;
    return {
      coverage: splitCoverage,
      scores: {
        retrieval_error_count: retrieval_errors.length,
        retrieval: estimateRetrieval(subset, evaluation),
        ...scores,
      },
    };
  }
  const splitReports = { development: reportSplit("development"), heldout: reportSplit("heldout") };

  const total = coverage(rows);
  const labelsByDocument = new Map<string, Set<string>>();
  for (const row of rows) {
    const document = normal(row.text);
    const labels = labelsByDocument.get(document) ?? new Set<string>();
    labels.add(row.language);
    labelsByDocument.set(document, labels);
  }
  const conflictingLanguageDocuments = [...labelsByDocument.values()].filter((labels) => labels.size > 1).length;
  const blockers: string[] = [];
  if (total.documents < target * languages.length ||
    Object.values(byLanguage).some((entry) => entry.documents_needed > 0)) {
    blockers.push("document_targets_incomplete");
  }
  if (Object.values(splitReports).some((entry) => entry.coverage.rows === 0)) blockers.push("missing_split");
  if (conflictingLanguageDocuments) blockers.push("conflicting_document_language_labels");
  if (Object.values(byLanguage).some(({ development, heldout }) =>
    [development, heldout].some(({ positive, negative }) => !positive || !negative),
  )) blockers.push("language_split_class_coverage_incomplete");
  if (total.paired !== total.rows) blockers.push("paired_review_coverage_incomplete");
  if (Object.values(independence).some((count) => count > 0)) blockers.push("cross_split_overlap");

  return {
    schema_version: "oasios-benchmark-readiness-v1",
    dataset_sha256: fingerprint(rows),
    target: { languages: languages.length, documents_per_language: target, documents: languages.length * target },
    structurally_ready: blockers.length === 0,
    blockers,
    coverage: total,
    by_language: byLanguage,
    conflicting_language_documents: conflictingLanguageDocuments,
    split_independence: independence,
    splits: splitReports,
    confidence_intervals: {
      method: "95% percentile bootstrap, resampling normalized event groups within each split",
      seed,
      replicates,
      minimum_defined_fraction: 0.95,
      interpretation: "Conditional on the observed sample and its event labels. Macro rates average defined language rates.",
    },
    limitations: [
      "Document counts use normalized text. Event and source overlap checks use normalized supplied labels.",
      "Near-duplicates, common source ownership, sample provenance and reviewer independence require external verification.",
      "Paired coverage counts valid distinct reviewer IDs and does not authenticate the reviews.",
    ],
  };
}
