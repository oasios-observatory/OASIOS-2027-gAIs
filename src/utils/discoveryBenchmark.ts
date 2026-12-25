import {
  concepts,
  language,
  languages,
  matches,
  packs,
  type Doc,
} from "./discovery.ts";

export type Judgment = { reviewer: string; relevant: boolean };
export type BenchmarkRow = {
  id: string;
  event: string;
  source: string;
  text: string;
  query: string;
  language: string;
  relevant: boolean;
  paths: string[];
  split: "development" | "heldout";
  reviews?: Judgment[];
};

export function benchmarkQuerySupported(query: string) {
  return (
    query.trim().length > 0 &&
    query.length <= 512 &&
    !/(?:^|\s|\()(domain|after|confidence):/.test(query)
  );
}

export function reviewPacket(rows: { d: Doc; event: string }[], query: string) {
  if (!benchmarkQuerySupported(query) || !rows.length)
    throw Error("Enter a query and include documents before exporting.");
  return [...new Map(rows.map((r) => [r.d.id, r])).values()].map(
    ({ d, event }) => ({
      id: d.id,
      event,
      source: d.source_name,
      text: [d.title, d.content].filter(Boolean).join(" "),
      query: query.trim(),
      language: null,
      relevant: null,
      paths: null,
      split: "development",
      reviews: [],
    }),
  );
}

const nonempty = (v: unknown) => typeof v === "string" && v.trim().length > 0;
const ratio = (x: number, n: number) => (n ? x / n : null);
function statistics(rows: BenchmarkRow[]) {
  let tp = 0,
    fp = 0,
    fn = 0,
    tn = 0,
    languageCorrect = 0,
    exact = 0;
  let paired = 0,
    agree = 0,
    aYes = 0,
    bYes = 0;
  const pairs = new Set<string>();
  for (const r of rows) {
    const hit = matches(
      { title: r.text, content: "", source_name: r.source } as Doc,
      r.query,
    );
    if (hit) {
      if (r.relevant) tp++;
      else fp++;
    } else if (r.relevant) fn++;
    else tn++;
    if (language(r.text) === r.language) languageCorrect++;
    const predicted = concepts(r.text).map((i) => packs[i][0]);
    if (
      predicted.length === r.paths.length &&
      predicted.every((p) => r.paths.includes(p))
    )
      exact++;
    if (r.reviews?.length === 2) {
      const [a, b] = r.reviews
        .map((j) => ({ ...j, reviewer: j.reviewer.trim().toLowerCase() }))
        .sort((x, y) => (x.reviewer < y.reviewer ? -1 : 1));
      pairs.add(JSON.stringify([a.reviewer, b.reviewer]));
      paired++;
      if (a.relevant === b.relevant) agree++;
      if (a.relevant) aYes++;
      if (b.relevant) bYes++;
    }
  }
  const expected = aYes * bYes + (paired - aYes) * (paired - bYes);
  return {
    n: rows.length,
    tp,
    fp,
    fn,
    tn,
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    f1: ratio(2 * tp, 2 * tp + fp + fn),
    language_accuracy: ratio(languageCorrect, rows.length),
    exact_path_accuracy: ratio(exact, rows.length),
    paired,
    agreement: ratio(agree, paired),
    cohen_kappa:
      pairs.size === 1
        ? ratio(agree * paired - expected, paired * paired - expected)
        : null,
    sources: new Set(rows.map((r) => r.source)).size,
    events: new Set(rows.map((r) => r.event)).size,
  };
}

export function evaluateBenchmark(
  input: unknown,
  split: BenchmarkRow["split"],
) {
  if (!Array.isArray(input) || !input.length)
    throw Error("Expected a nonempty benchmark array");
  const ids = new Set<string>(),
    seen = new Map<string, string>();
  const allowed = new Set(packs.map((p) => p[0]));
  const rows: BenchmarkRow[] = [];
  for (const [index, r] of (input as BenchmarkRow[]).entries()) {
    if (
      !r ||
      ![r.id, r.source, r.event, r.text, r.query].every(nonempty) ||
      !benchmarkQuerySupported(r.query) ||
      !languages.includes(r.language) ||
      typeof r.relevant !== "boolean" ||
      !["development", "heldout"].includes(r.split) ||
      !Array.isArray(r.paths) ||
      !r.paths.every((p) => allowed.has(p)) ||
      new Set(r.paths).size !== r.paths.length ||
      ids.has(r.id) ||
      (r.reviews !== undefined &&
        (!Array.isArray(r.reviews) ||
          ![0, 2].includes(r.reviews.length) ||
          r.reviews.some(
            (j) =>
              !j || !nonempty(j.reviewer) || typeof j.relevant !== "boolean",
          ) ||
          new Set(r.reviews.map((j) => j.reviewer.trim().toLowerCase()))
            .size !== r.reviews.length))
    ) {
      throw Error(
        "Invalid, incomplete or duplicated benchmark row " + (index + 1),
      );
    }
    ids.add(r.id);
    for (const key of [
      "event:" + r.event.trim(),
      "text:" +
        r.text.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " "),
    ]) {
      if (seen.has(key) && seen.get(key) !== r.split)
        throw Error("Cross-split leakage at row " + (index + 1));
      seen.set(key, r.split);
    }
    if (r.split === split) rows.push(r);
  }
  if (!rows.length) throw Error("No rows for " + split);
  const predictions = new Map(rows.map((r) => [r.id, concepts(r.text)]));
  const byLanguage = Object.fromEntries(
    languages.flatMap((code) => {
      const subset = rows.filter((r) => r.language === code);
      return subset.length ? [[code, statistics(subset)] as const] : [];
    }),
  );
  const scores = Object.values(byLanguage).flatMap((s) =>
    s.f1 === null ? [] : [s.f1],
  );
  const retrieval_errors = rows.flatMap((r) => {
    const hit = matches(
      { title: r.text, content: "", source_name: r.source } as Doc,
      r.query,
    );
    return hit === r.relevant
      ? []
      : [
          {
            id: r.id,
            language: r.language,
            error: hit ? "false_positive" : "false_negative",
          },
        ];
  });
  return {
    split,
    retrieval_errors,
    overall: statistics(rows),
    macro_f1: ratio(
      scores.reduce((a, b) => a + b, 0),
      scores.length,
    ),
    macro_languages: scores.length,
    by_language: byLanguage,
    by_concept: Object.fromEntries(
      packs.map(([path], i) => {
        const subset = rows.filter(
          (r) => r.paths.includes(path) || predictions.get(r.id)!.includes(i),
        );
        const tp = subset.filter(
          (r) => r.paths.includes(path) && predictions.get(r.id)!.includes(i),
        ).length;
        const fp = subset.filter((r) => !r.paths.includes(path)).length;
        const fn = subset.length - tp - fp;
        return [
          path,
          {
            tp,
            fp,
            fn,
            precision: ratio(tp, tp + fp),
            recall: ratio(tp, tp + fn),
            f1: ratio(2 * tp, 2 * tp + fp + fn),
          },
        ];
      }),
    ),
  };
}
