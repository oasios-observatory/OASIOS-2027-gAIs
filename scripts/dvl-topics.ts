import { readFileSync } from "node:fs";
import { loadSourcePanel } from "../server/sourcePanel.ts";
import { createOllamaEmbedder } from "../server/topicClustering.ts";
import type { TopicCandidateInput } from "../server/topicNoiseFilter.ts";
import {
  generateEightWeekReviewReport,
  matchEventsToApprovedTopics,
  proposeWeeklyTopics,
  reviewTopic,
  type TopicReviewDecision,
} from "../server/topicReview.ts";
import type { WeeklySnapshotV1 } from "../server/weeklySnapshot.ts";

function parseFlags(args: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const val = args[i + 1];
    if (val === undefined || val.startsWith("--")) out[key] = "true";
    else {
      out[key] = val;
      i += 1;
    }
  }
  return out;
}

function loadSnapshotEvents(
  snapshot: WeeklySnapshotV1,
  eventsPath?: string
): TopicCandidateInput[] {
  if (eventsPath) {
    return JSON.parse(readFileSync(eventsPath, "utf8")) as TopicCandidateInput[];
  }
  return snapshot.clusters.map((c) => {
    const ext = c as unknown as Record<string, unknown>;
    return {
      event_cluster_id: c.event_cluster_id,
      title: typeof ext.title === "string" ? ext.title : c.event_cluster_id,
      description: typeof ext.description === "string" ? ext.description : "",
      canonical_url: c.canonical_url,
      independent_root_domains: c.independent_root_domains,
      independent_source_count: c.independent_source_count,
      member_feed_ids: Array.isArray(ext.member_feed_ids)
        ? (ext.member_feed_ids as string[])
        : undefined,
      categories: Array.isArray(ext.categories)
        ? (ext.categories as string[])
        : undefined,
    };
  });
}

try {
  const [command, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);
  const { panel } = loadSourcePanel(flags.panel);

  if (command === "propose") {
    const snapshotPath = flags.snapshot;
    const poolPath = flags.out ?? flags.pool;
    if (!snapshotPath || !poolPath) {
      throw new Error(
        "Usage: dvl-topics propose --snapshot weekly.json --out pool.jsonl [--events events.json] [--model bge-m3] [--threshold 0.78]"
      );
    }
    const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as WeeklySnapshotV1;
    const events = loadSnapshotEvents(snapshot, flags.events);
    const embedder = createOllamaEmbedder(flags.model ?? "bge-m3", flags.host);
    const result = await proposeWeeklyTopics({
      poolPath,
      snapshot,
      events,
      panel,
      embedder,
      cosineThreshold: flags.threshold ? Number(flags.threshold) : undefined,
    });
    console.log(JSON.stringify(result, null, 2));
  } else if (command === "review") {
    const poolPath = flags.pool;
    const topicId = flags.topic;
    const decision = flags.decision as TopicReviewDecision;
    const reason = flags.reason;
    const reviewedBy = flags.reviewer ?? "human-reviewer";
    if (!poolPath || !topicId || !decision || !reason) {
      throw new Error(
        "Usage: dvl-topics review --pool pool.jsonl --topic ID --decision approve|merge|reject --reason TEXT [--into TARGET_ID] [--reviewer ID] [--threshold 0.78]"
      );
    }
    const updated = reviewTopic({
      poolPath,
      topicId,
      decision,
      reason,
      reviewedBy,
      mergedIntoTopicId: flags.into,
      cosineThreshold: flags.threshold ? Number(flags.threshold) : undefined,
    });
    console.log(JSON.stringify(updated, null, 2));
  } else if (command === "match") {
    const poolPath = flags.pool;
    const snapshotPath = flags.snapshot;
    if (!poolPath || !snapshotPath) {
      throw new Error(
        "Usage: dvl-topics match --pool pool.jsonl --snapshot new_weekly.json [--events events.json] [--model bge-m3] [--no-record]"
      );
    }
    const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as WeeklySnapshotV1;
    const events = loadSnapshotEvents(snapshot, flags.events);
    const embedder = createOllamaEmbedder(flags.model ?? "bge-m3", flags.host);
    const result = await matchEventsToApprovedTopics({
      poolPath,
      snapshot,
      events,
      panel,
      embedder,
      recordMatch: flags["no-record"] !== "true",
    });
    console.log(JSON.stringify(result, null, 2));
  } else if (command === "review-8w") {
    const poolPath = flags.pool;
    if (!poolPath) {
      throw new Error("Usage: dvl-topics review-8w --pool pool.jsonl");
    }
    console.log(JSON.stringify(generateEightWeekReviewReport(poolPath), null, 2));
  } else {
    throw new Error("Usage: dvl-topics propose|review|match|review-8w [options]");
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
