import fs from "node:fs";
import { language, matches, concepts, packs } from "../src/utils/discovery.ts";
const input = process.argv[2];
const rows = input
  ? JSON.parse(fs.readFileSync(input, "utf8"))
  : packs.flatMap((p, i) =>
      p
        .slice(1)
        .map((alias, j) => ({
          language:
            "en zh ja ko ru de fr es ar hi pt sr pl it nl tr he fa id vi".split(
              " ",
            )[j],
          text: alias.split("|")[0],
          query: p[1].split("|")[0],
          relevant: true,
          paths: [packs[i][0]],
        })),
    );
const report = {};
for (const r of rows) {
  if (
    typeof r.text !== "string" ||
    typeof r.relevant !== "boolean" ||
    typeof r.query !== "string" ||
    !Array.isArray(r.paths) ||
    !r.language
  )
    throw Error("Invalid benchmark row");
  const x = (report[r.language] ??= {
    n: 0,
    languageCorrect: 0,
    tp: 0,
    fp: 0,
    fn: 0,
    exact: 0,
  });
  x.n++;
  if (language(r.text) === r.language) x.languageCorrect++;
  const hit = matches({ title: r.text, source_name: "", content: "" }, r.query);
  if (hit && r.relevant) x.tp++;
  if (hit && !r.relevant) x.fp++;
  if (!hit && r.relevant) x.fn++;
  if (
    JSON.stringify(
      concepts(r.text)
        .map((i) => packs[i][0])
        .sort(),
    ) === JSON.stringify([...r.paths].sort())
  )
    x.exact++;
}
console.log(
  JSON.stringify(
    {
      dataset:
        input || "Dictionary consistency only. No independent evaluation.",
      count: rows.length,
      report,
    },
    null,
    2,
  ),
);
