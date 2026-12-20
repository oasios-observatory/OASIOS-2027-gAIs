import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import { createBuiltinFeedCatalog, getSourceGovernance } from "../feedConnectors.ts";
import { registerSignalsAndAnalysisRoutes } from "../routes/signalsAndAnalysisRoutes.ts";
import { OasiosStore, store } from "../store.ts";

test("all built-in feeds with All Rights Reserved license terms are in the All Rights Reserved category", () => {
  const catalog = createBuiltinFeedCatalog();
  const arrFeeds = catalog.filter((f) => {
    const gov = getSourceGovernance(f.source_slug ?? f.name);
    return /all rights reserved/i.test(gov.license_terms);
  });
  assert.ok(arrFeeds.length >= 2, "Expected at least MIT Tech Review and Ars Technica");
  for (const feed of arrFeeds) {
    assert.equal(
      feed.category,
      "All Rights Reserved",
      `Expected ${feed.id} (${feed.name}) to be categorized as All Rights Reserved`
    );
  }
});

test("store migrates persisted All Rights Reserved built-in feeds and remembers deleted preset feeds across reload", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oasios-feeds-"));
  const storePath = path.join(dir, "oasios_store.json");
  try {
    const first = new OasiosStore(storePath, null);
    first.ensureSeeded();
    const mit = first.feeds.get("mit_tech_review");
    assert.ok(mit);
    assert.equal(mit.category, "All Rights Reserved");

    // Simulate legacy persisted store with mit_tech_review still in Tech & AI News
    const snapshot = JSON.parse(fs.readFileSync(storePath, "utf8")) as {
      feeds: Array<Record<string, unknown>>;
    };
    const mitRow = snapshot.feeds.find((f) => f.id === "mit_tech_review");
    assert.ok(mitRow);
    mitRow.category = "Tech & AI News";
    fs.writeFileSync(storePath, JSON.stringify(snapshot, null, 2), "utf8");

    const migrated = new OasiosStore(storePath, null);
    migrated.ensureSeeded();
    assert.equal(
      migrated.feeds.get("mit_tech_review")?.category,
      "All Rights Reserved"
    );

    // Move a feed to another category and delete a preset feed
    const moved = migrated.setFeedCategory("bair_blog", "Academic & Preprints");
    assert.equal(moved?.category, "Academic & Preprints");
    assert.equal(migrated.deleteFeed("mit_tech_review"), true);
    assert.equal(migrated.feeds.has("mit_tech_review"), false);

    // Reload from disk and verify deletion and move both persist
    const reloaded = new OasiosStore(storePath, null);
    reloaded.ensureSeeded();
    assert.equal(reloaded.feeds.has("mit_tech_review"), false);
    assert.equal(
      reloaded.feeds.get("bair_blog")?.category,
      "Academic & Preprints"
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

    const preset = createBuiltinFeedCatalog().find((f) => f.id === "bair_blog")!;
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
      body: JSON.stringify({ category: "All Rights Reserved" }),
    });
    assert.equal(okPatch.status, 200);
    const patchJson = (await okPatch.json()) as { feed: { category: string } };
    assert.equal(patchJson.feed.category, "All Rights Reserved");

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
