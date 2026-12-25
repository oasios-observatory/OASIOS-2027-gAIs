import test from "node:test";
import assert from "node:assert/strict";
import {
  reviewGroups,
  reviewKey,
  reviews,
  type Review,
} from "../utils/evidenceReview.ts";
import {
  buildDiscoveryBackup,
  parseDiscoveryBackup,
} from "../utils/discoveryBackup.ts";
import {
  evaluateBenchmark,
  reviewPacket,
} from "../utils/discoveryBenchmark.ts";
import { packs, type Doc } from "../utils/discovery.ts";

const docs = ["a", "b"].map(
  (id) => ({ id, title: id, content: "text", source_name: "source" }) as Doc,
);
const base: Review = {
  path: packs[0][0],
  claim: "Capacity increases",
  reviewer: "r1",
  stance: "Supports",
  rationale: "recorded finding",
  recorded: new Date(0).toISOString(),
};
const notes = {
  a: { [reviewKey]: JSON.stringify([base]), hypothesis: "existing" },
  b: { [reviewKey]: JSON.stringify([{ ...base, stance: "Contradicts" }]) },
};

test("review history survives Discovery backups and distinguishes shared events from opposing documents", () => {
  const backup = buildDiscoveryBackup({
    scope: "test",
    query: "",
    cutoff: "",
    digest: null,
    state: {
      docs,
      notes,
      links: { a: "event", b: "event" },
      watch: [],
      log: [],
    },
  });
  const state = parseDiscoveryBackup(JSON.stringify(backup)).state;
  assert.deepEqual(state.notes, notes);
  const result = reviewGroups([...docs, docs[0]], state.notes, state.links);
  assert.equal(result.rows[0].conflict, true);
  assert.equal(result.rows[0].events, 1);
  assert.deepEqual(result.rows[0].counts, [1, 1, 0]);
});

test("revision, withdrawal, unrelated claim and malformed histories do not create false conflicts", () => {
  const b = JSON.stringify([
    ...reviews(notes.b[reviewKey]),
    { ...base, stance: "Ambiguous" },
    { ...base, path: packs[1][0], stance: "Contradicts" },
  ]);
  const groups = reviewGroups(docs, { ...notes, b: { [reviewKey]: b } }, {});
  assert.equal(groups.rows.length, 2);
  assert.ok(groups.rows.every((g) => !g.conflict));
  const withdrawn = JSON.stringify([base, { ...base, withdrawn: true }]);
  const result = reviewGroups(
    docs,
    { a: { [reviewKey]: withdrawn }, b: { [reviewKey]: "bad" } },
    {},
  );
  assert.deepEqual(result.invalid, ["b"]);
  assert.equal(result.rows.length, 0);
});

const labels = reviewPacket(
  docs.map((d) => ({ d, event: d.id })),
  '"ai safety"',
).map((r, i) => ({
  ...r,
  text: i ? "Public transport" : "AI safety",
  language: "en",
  relevant: !i,
  paths: i ? [] : [packs[1][0]],
  reviews: [
    { reviewer: "x", relevant: !i },
    { reviewer: "y", relevant: !i },
  ],
}));

test("benchmark scoring preserves true negatives, agreement and undefined rates", () => {
  const report = evaluateBenchmark(labels, "development");
  assert.equal(report.overall.cohen_kappa, 1);
  assert.equal(report.overall.tn, 1);
  assert.equal(report.macro_f1, 1);
  assert.equal(
    evaluateBenchmark([labels[1]], "development").overall.precision,
    null,
  );
  assert.equal(report.by_concept[packs[1][0]].tp, 1);
});

test("benchmark rejects unlabelled packets, duplicate reviewers and leakage", () => {
  assert.throws(() =>
    evaluateBenchmark(
      reviewPacket(
        docs.map((d) => ({ d, event: d.id })),
        "AI",
      ),
      "development",
    ),
  );
  assert.throws(() =>
    evaluateBenchmark(
      [{ ...labels[0], reviews: Array(2).fill(labels[0].reviews[0]) }],
      "development",
    ),
  );
  for (const overlap of [
    { event: labels[0].event },
    { text: labels[0].text.toUpperCase() },
  ]) {
    assert.throws(
      () =>
        evaluateBenchmark(
          [labels[0], { ...labels[1], ...overlap, split: "heldout" }],
          "heldout",
        ),
      /leakage/,
    );
  }
});
