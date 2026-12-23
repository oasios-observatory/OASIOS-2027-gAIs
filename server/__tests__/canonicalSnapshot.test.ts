import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { latestCanonical } from "../canonicalSnapshot.ts";
test("latest canonical snapshot uses validated timestamps and flags incompatible manifests", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canonical-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal((await latestCanonical(dir)).snapshot, null);
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8")) as { version: string };
  const rawSeed = JSON.parse(
    fs.readFileSync("reports/canonical-presets-2026-12-22T12-12-00-998Z.json", "utf8"),
  );
  // Keep historical snapshot files intact; stamp the temp-dir fixture with the current engine version.
  const seed = { ...rawSeed, engine_version: pkg.version };
  const write = (name: string, value: unknown) =>
    fs.writeFileSync(path.join(dir, "canonical-presets-" + name + ".json"), JSON.stringify(value));
  write("z", seed);
  write("bad", { ...seed, generated_at: "2030-01-01", results: [] });
  const active = await latestCanonical(dir);
  assert.equal(active.snapshot?.compatible, true);
  assert.equal(active.snapshot?.all_valid, true);
  assert.equal(active.snapshot?.results.length, 11);
  assert.equal(typeof active.snapshot?.results[0]?.max_alignment_lag, "number");
  assert.equal(typeof active.snapshot?.results[0]?.peak_flashpoint_risk, "number");
  assert.equal(typeof active.snapshot?.results[0]?.transition_regime, "string");
  write("invalid", {
    ...seed,
    generated_at: "2026-12-29T00:00:00.000Z",
    results: seed.results.map((r: Record<string, unknown>, i: number) =>
      i === 0 ? { ...r, validator_valid: false } : r,
    ),
  });
  const invalid = await latestCanonical(dir);
  assert.equal(invalid.snapshot?.all_valid, false);
  assert.equal(invalid.snapshot?.compatible, false);
  write("a", { ...seed, generated_at: "2027-01-01", engine_version: "old" });
  assert.equal((await latestCanonical(dir)).snapshot?.compatible, false);
});
