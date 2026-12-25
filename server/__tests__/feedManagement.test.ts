import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import { createBuiltinFeedCatalog, getSourceGovernance } from "../feedConnectors.ts";
import { registerSignalsAndAnalysisRoutes } from "../routes/signalsAndAnalysisRoutes.ts";
import { OasiosStore, store } from "../store.ts";

test("default built-in feed catalog contains only 4 official public-API feeds and excludes All Rights Reserved publishers", () => {
  const catalog = createBuiltinFeedCatalog();
  assert.equal(catalog.length, 4);
  assert.deepEqual(
    catalog.map((f) => f.id).sort(),
    ["arxiv_cs_ai", "github_frontier", "hn_ai_signals", "huggingface_papers"]
  );
  for (const feed of catalog) {
    assert.equal(feed.builtin, true);
    assert.notEqual(feed.category, "All Rights Reserved");
    assert.notEqual(feed.kind, "rss_atom");
    const gov = getSourceGovernance(feed.source_slug ?? feed.name);
    assert.equal(/all rights reserved/i.test(gov.license_terms), false);
  }
  // Prior sources stay registered in SOURCE_GOVERNANCE_REGISTRY for historical signals and manual re-adds
  assert.match(getSourceGovernance("mit_tech_review").license_terms, /all rights reserved/i);
  assert.match(getSourceGovernance("ars_technica").license_terms, /all rights reserved/i);
});

test("store migrates persisted legacy All Rights Reserved built-in feeds and remembers deleted preset feeds across reload", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-feeds-"));
  const storePath = path.join(dir, "oasios_store.json");
  try {
    const first = new OasiosStore(storePath, null);
    first.ensureSeeded();
    assert.equal(first.feeds.size, 4);
    assert.ok(first.feeds.has("arxiv_cs_ai"));

    // Simulate legacy persisted store containing retired mit_tech_review in Tech & AI News
    const snapshot = JSON.parse(fs.readFileSync(storePath, "utf8")) as {
      feeds: Array<Record<string, unknown>>;
    };
    snapshot.feeds.push({
      id: "mit_tech_review",
      name: "MIT Technology Review AI",
      category: "Tech & AI News",
      kind: "rss_atom",
      source_slug: "mit_tech_review",
      url: "https://www.technologyreview.com/topic/artificial-intelligence/feed",
      description: "Legacy feed fixture.",
      enabled: true,
      builtin: true,
      last_synced_at: null,
      last_status: "idle",
      last_error: null,
      last_fetched_count: 0,
      last_ingested_count: 0,
      last_duplicate_count: 0,
    });
    fs.writeFileSync(storePath, JSON.stringify(snapshot, null, 2), "utf8");

    const migrated = new OasiosStore(storePath, null);
    migrated.ensureSeeded();
    assert.equal(
      migrated.feeds.get("mit_tech_review")?.category,
      "All Rights Reserved"
    );

    // Move an active default feed to another category and delete a preset feed
    const moved = migrated.setFeedCategory("arxiv_cs_ai", "Research Labs");
    assert.equal(moved?.category, "Research Labs");
    assert.equal(migrated.deleteFeed("hn_ai_signals"), true);
    assert.equal(migrated.feeds.has("hn_ai_signals"), false);

    // Reload from disk and verify deletion and move both persist (hn_ai_signals is NOT re-added)
    const reloaded = new OasiosStore(storePath, null);
    reloaded.ensureSeeded();
    assert.equal(reloaded.feeds.has("hn_ai_signals"), false);
    assert.equal(
      reloaded.feeds.get("arxiv_cs_ai")?.category,
      "Research Labs"
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("feed routes support category updates, reject invalid categories, and delete preset feeds", async () => {
  const originalFeeds = new Map(store.feeds);
  const originalDeleted = new Set(store.deletedBuiltinFeedIds);
  const app = express();
  app.use(express.json());
  const router = express.Router();
  registerSignalsAndAnalysisRoutes(router);
  app.use("/api", router);

  const server = app.listen(0);
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}/api`;

    const preset = createBuiltinFeedCatalog().find((f) => f.id === "arxiv_cs_ai")!;
    store.feeds.set(preset.id, { ...preset });

    const badPatch = await fetch(`${baseUrl}/signals/feeds/${preset.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: "Nonexistent Category" }),
    });
    assert.equal(badPatch.status, 400);

    const okPatch = await fetch(`${baseUrl}/signals/feeds/${preset.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: "Research Labs" }),
    });
    assert.equal(okPatch.status, 200);
    const patchJson = (await okPatch.json()) as { feed: { category: string } };
    assert.equal(patchJson.feed.category, "Research Labs");

    const delRes = await fetch(`${baseUrl}/signals/feeds/${preset.id}`, {
      method: "DELETE",
    });
    assert.equal(delRes.status, 200);
    const delJson = (await delRes.json()) as { deleted: boolean };
    assert.equal(delJson.deleted, true);
    assert.equal(store.feeds.has(preset.id), false);
  } finally {
    store.feeds.clear();
    for (const [k, v] of originalFeeds.entries()) store.feeds.set(k, v);
    store.deletedBuiltinFeedIds.clear();
    for (const id of originalDeleted) store.deletedBuiltinFeedIds.add(id);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
