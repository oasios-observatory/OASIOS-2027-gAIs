import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFeedsBackup,
  buildSetupBundle,
  parseFeedsBackup,
  parseSetupBundle,
  partitionIncomingFeeds,
  SETUP_BACKUP_SCHEMA,
} from "../utils/setupBackup.ts";
import { APP_REVISION, ENGINE_COMPAT_VERSION } from "../constants/version.ts";
import type { FeedSourceItem, SourceGovernanceOverride } from "../types";

const sampleFeeds: FeedSourceItem[] = [
  {
    id: "arxiv_cs_ai",
    name: "arXiv AI & Society Preprints",
    category: "Academic & Preprints",
    kind: "arxiv",
    source_slug: "arxiv",
    url: "https://export.arxiv.org/api/query?search_query=cat:cs.AI",
    description: "Official arXiv Atom API feed.",
    enabled: true,
    builtin: true,
    last_synced_at: null,
    last_status: "idle",
    last_error: null,
    last_fetched_count: 0,
    last_ingested_count: 0,
    last_duplicate_count: 0,
  },
  {
    id: "custom_1",
    name: "Example Custom Feed",
    category: "Custom Feeds",
    kind: "rss_atom",
    url: "https://example.org/rss.xml/",
    description: "Custom feed.",
    enabled: false,
    builtin: false,
    last_synced_at: null,
    last_status: "idle",
    last_error: null,
    last_fetched_count: 0,
    last_ingested_count: 0,
    last_duplicate_count: 0,
  },
];

const sampleGovernance: SourceGovernanceOverride[] = [
  {
    slug: "arxiv",
    review_status: "preprint_unreviewed",
    editorial_note: "Checked manually.",
    verified_at: "2026-12-25T00:00:00Z",
  },
];

test("setupBackup builds and parses all-feeds and custom-feeds backups while filtering unsafe URLs", () => {
  const allBackup = buildFeedsBackup(sampleFeeds, "all", "2026-12-25T00:00:00.000Z");
  assert.equal(allBackup.format, "oasios-feeds-backup");
  assert.equal(allBackup.scope, "all");
  assert.equal(allBackup.feeds.length, 2);

  const customBackup = buildFeedsBackup(sampleFeeds, "custom", "2026-12-25T00:00:00.000Z");
  assert.equal(customBackup.format, "oasios-custom-feeds-backup");
  assert.equal(customBackup.feeds.length, 1);
  assert.equal(customBackup.feeds[0]?.name, "Example Custom Feed");

  const parsed = parseFeedsBackup(
    JSON.stringify({
      feeds: [
        ...allBackup.feeds,
        { name: "Bad Protocol", url: "javascript:alert(1)" },
        { name: "", url: "https://example.org/no-name.xml" },
      ],
    }),
  );
  assert.equal(parsed.entries.length, 2);
  assert.equal(parsed.invalidCount, 2);
});

test("partitionIncomingFeeds deduplicates by normalized URL including trailing slash and hash", () => {
  const { toImport, duplicatesSkipped } = partitionIncomingFeeds(
    [
      { name: "Dup Custom", url: "https://EXAMPLE.ORG/rss.xml#section" },
      { name: "Brand New", url: "https://new.example.org/feed.xml" },
      { name: "Dup New", url: "https://new.example.org/feed.xml/" },
    ],
    sampleFeeds,
  );
  assert.equal(toImport.length, 1);
  assert.equal(toImport[0]?.name, "Brand New");
  assert.equal(duplicatesSkipped, 2);
});

test("setupBackup round-trips unified oasios-setup-bundle-v1 across database, feeds, and source governance", () => {
  const db = {
    format: "oasios-db-bundle",
    version: "1.0.0",
    experiments: [{ id: "e1" }],
    parameterSets: [{ id: "p1" }],
    scenarios: [{ id: "s1" }],
    validationRecords: [],
    signals: [{ id: "sg1" }, { id: "sg2" }],
  };
  const bundle = buildSetupBundle({
    database: db,
    feeds: sampleFeeds,
    sourceGovernanceOverrides: sampleGovernance,
    exportedAt: "2026-12-25T12:00:00.000Z",
  });
  assert.equal(bundle.schema_version, SETUP_BACKUP_SCHEMA);
  assert.equal(bundle.app_revision, APP_REVISION);
  assert.equal(bundle.engine_version, ENGINE_COMPAT_VERSION);
  assert.deepEqual(bundle.counts, {
    experiments: 1,
    parameter_sets: 1,
    scenarios: 1,
    validation_records: 0,
    signals: 2,
    feeds: 2,
    source_governance_overrides: 1,
  });

  const parsed = parseSetupBundle(JSON.stringify(bundle));
  assert.equal(parsed.schemaVersion, SETUP_BACKUP_SCHEMA);
  assert.equal(parsed.database?.format, "oasios-db-bundle");
  assert.equal(parsed.feeds.length, 2);
  assert.equal(parsed.governanceOverrides.length, 1);
  assert.equal(parsed.governanceOverrides[0]?.slug, "arxiv");

  assert.throws(() => parseSetupBundle(JSON.stringify({ schema_version: "wrong" })));
});
