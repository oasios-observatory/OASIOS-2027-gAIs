import assert from "node:assert/strict";
import test from "node:test";
import { buildAtlasSummary, normalizeCountryName, projectLonLat } from "../utils/atlas.ts";

test("normalizeCountryName maps common aliases to world-atlas canonical names", () => {
  assert.equal(normalizeCountryName("usa"), "United States of America");
  assert.equal(normalizeCountryName("United States"), "United States of America");
  assert.equal(normalizeCountryName("UK"), "United Kingdom");
  assert.equal(normalizeCountryName("South Korea"), "South Korea");
  assert.equal(normalizeCountryName("republic of korea"), "South Korea");
  assert.equal(normalizeCountryName("Türkiye"), "Turkey");
  assert.equal(normalizeCountryName("   "), null);
  assert.equal(normalizeCountryName(undefined), null);
});

test("buildAtlasSummary separates verified countries from language hubs and tracks diffusion", () => {
  const rows = [
    {
      d: { id: "d1", title: "English AI Safety Report" },
      lang: "en",
      event: "evt-1",
      date: "2026-10-01T00:00:00.000Z",
      topics: [1, 5],
      priority: 0.8,
    },
    {
      d: { id: "d2", title: "Japanese AI Safety Report" },
      lang: "ja",
      event: "evt-1",
      date: "2026-10-04T00:00:00.000Z",
      topics: [1],
      priority: 0.7,
    },
    {
      d: { id: "d3", title: "Chinese Semiconductor Brief" },
      lang: "zh",
      event: "evt-2",
      date: "2026-10-02T00:00:00.000Z",
      topics: [2],
      priority: 0.6,
    },
  ];

  const notes = {
    d1: { country: "USA", stage: "Confirmed" },
    d2: { country: "", stage: "Collected" },
    d3: { country: "China", stage: "Emerging" },
  };

  const summary = buildAtlasSummary(rows, notes);

  assert.equal(summary.totalDocs, 3);
  assert.equal(summary.totalEvents, 2);
  assert.equal(summary.verifiedCountryDocs, 2);
  assert.equal(summary.unknownCountryDocs, 1);

  assert.equal(summary.countries.length, 2);
  assert.deepEqual(
    summary.countries.map((c) => c.name).sort(),
    ["China", "United States of America"],
  );

  // Language-to-concept links
  assert.equal(summary.links.length, 4);
  assert.equal(summary.observedLanguages.length, 3);
  assert.equal(summary.missingConfiguredLanguages.length, 17);

  // Multi-language event diffusion sorted chronologically
  assert.equal(summary.diffusions.length, 1);
  assert.equal(summary.diffusions[0].eventKey, "evt-1");
  assert.equal(summary.diffusions[0].spanDays, 3);
  assert.deepEqual(
    summary.diffusions[0].observations.map((o) => o.lang),
    ["en", "ja"],
  );
});

test("projectLonLat stays inside SVG viewBox bounds", () => {
  const [x0, y0] = projectLonLat(-180, 84);
  const [x1, y1] = projectLonLat(180, -58);
  assert.equal(x0, 0);
  assert.equal(y0, 0);
  assert.equal(x1, 900);
  assert.equal(y1, 400);
});
