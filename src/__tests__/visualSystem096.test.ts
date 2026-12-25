import test from "node:test";
import assert from "node:assert/strict";
import { APP_REVISION, APP_REVISION_LABEL, ENGINE_COMPAT_VERSION } from "../constants/version.ts";
import {
  contrastRatio,
  formatAccessibleValue,
  hasNonLatin1Chars,
  loadDensityMode,
  PDF_UNICODE_LIMITATION_NOTE,
  saveDensityMode,
} from "../utils/densityPreference.ts";

function createMemoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

test("0.9.6 revision metadata separates UI revision from frozen engine version", () => {
  assert.match(APP_REVISION, /^(?:0\.9\.\d+|1\.0\.\d+(?:-rc\.\d+)?)$/);
  assert.equal(APP_REVISION_LABEL, `v${APP_REVISION}`);
  assert.equal(ENGINE_COMPAT_VERSION, "0.9.0");
});

test("0.9.6 density preference scopes by account, validates values, and tolerates blocked storage", () => {
  const mem = createMemoryStorage();
  assert.equal(loadDensityMode("u1:local", mem), "comfortable");

  saveDensityMode("u1:local", "compact", mem);
  assert.equal(loadDensityMode("u1:local", mem), "compact");
  assert.equal(loadDensityMode("u2:local", mem), "comfortable");

  mem.setItem("oasios:095:u3_local:density", "invalid");
  assert.equal(loadDensityMode("u3:local", mem), "comfortable");

  const blocked = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  assert.equal(loadDensityMode("u1:local", blocked), "comfortable");
  assert.doesNotThrow(() => saveDensityMode("u1:local", "compact", blocked));
});

test("0.9.6 core semantic tokens satisfy WCAG 2.2 AA contrast thresholds", () => {
  // Normal text >= 4.5:1
  assert.ok(contrastRatio("#ffffff", "#076d70") >= 4.5);
  assert.ok(contrastRatio("#087f83", "#ffffff") >= 4.5);
  assert.ok(contrastRatio("#334e68", "#ffffff") >= 4.5);
  assert.ok(contrastRatio("#475569", "#ffffff") >= 4.5);
  assert.ok(contrastRatio("#102a43", "#f5f8fb") >= 4.5);

  // Essential non-text focus indicators >= 3.0:1
  assert.ok(contrastRatio("#0d9488", "#ffffff") >= 3.0);
  assert.ok(contrastRatio("#0d9488", "#f5f8fb") >= 3.0);
  assert.ok(contrastRatio("#d97706", "#102a43") >= 3.0);
});

test("0.9.6 formatAccessibleValue distinguishes unavailable data from measured zero and negatives", () => {
  const zero = formatAccessibleValue(0, { decimals: 3, unit: "index" });
  assert.equal(zero.isUnavailable, false);
  assert.equal(zero.text, "0.000 index");

  const neg = formatAccessibleValue(-0.125, { decimals: 3 });
  assert.equal(neg.isUnavailable, false);
  assert.equal(neg.text, "-0.125");

  for (const missing of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
    const out = formatAccessibleValue(missing, { unit: "index" });
    assert.equal(out.isUnavailable, true);
    assert.equal(out.text, "—");
    assert.equal(out.ariaLabel, "Unavailable (index)");
  }
});

test("0.9.6 PDF Unicode limitation helper detects non-Latin-1 scripts accurately", () => {
  assert.ok(PDF_UNICODE_LIMITATION_NOTE.includes("Print"));
  assert.equal(hasNonLatin1Chars("OASIOS 0.9.6 — cafe\u00e9"), true); // em-dash is outside Latin-1
  assert.equal(hasNonLatin1Chars("OASIOS 0.9.6 - caf\u00e9"), false);
  assert.equal(hasNonLatin1Chars("Прогноз ИИ"), true); // Cyrillic
  assert.equal(hasNonLatin1Chars("الذكاء الاصطناعي 2026"), true); // Arabic
  assert.equal(hasNonLatin1Chars("超级智能"), true); // Chinese
  assert.equal(hasNonLatin1Chars("超知能"), true); // Japanese
});
