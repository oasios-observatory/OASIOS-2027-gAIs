import fs from "node:fs";
import path from "node:path";

export interface ResourceSnapshot {
  http_requests: number;
  wall_clock_seconds: number;
  llm_calls: number;
  embedding_calls: number;
  disk_delta_mb: number;
}

export interface ResourceBudgets {
  max_http_requests_per_cycle: number;
  max_wall_clock_seconds_per_cycle: number;
  max_llm_calls_per_cycle: number;
  max_embedding_calls_per_cycle: number;
  max_disk_delta_mb_per_week: number;
  max_active_studies?: number;
  max_cycles_per_study?: number;
}

export interface ResourceBudgetCheckResult {
  ok: boolean;
  exceeded: string[];
  snapshot: ResourceSnapshot;
}

export interface ResourceTracker {
  recordHttpRequests: (count?: number) => void;
  recordLlmCalls: (count?: number) => void;
  recordEmbeddingCalls: (count?: number) => void;
  snapshot: () => ResourceSnapshot;
  checkBudgets: (budgets: ResourceBudgets) => ResourceBudgetCheckResult;
}

export function emptyResourceSnapshot(): ResourceSnapshot {
  return {
    http_requests: 0,
    wall_clock_seconds: 0,
    llm_calls: 0,
    embedding_calls: 0,
    disk_delta_mb: 0,
  };
}

function measureDirectoryBytes(dirPath: string): number {
  const root = path.resolve(dirPath);
  if (!fs.existsSync(root)) return 0;
  let total = 0;
  const stack: string[] = [root];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.endsWith(".lock") || entry.name.endsWith(".tmp")) continue;
      const fullPath = path.join(current, entry.name);
      try {
        const stat = fs.lstatSync(fullPath);
        if (stat.isSymbolicLink()) continue;
        if (stat.isDirectory()) {
          stack.push(fullPath);
        } else if (stat.isFile()) {
          total += stat.size;
        }
      } catch {
        continue;
      }
    }
  }
  return total;
}

export function checkResourceBudgets(
  snapshot: ResourceSnapshot,
  budgets: ResourceBudgets
): ResourceBudgetCheckResult {
  const exceeded: string[] = [];
  if (snapshot.http_requests > budgets.max_http_requests_per_cycle) {
    exceeded.push(
      `http_requests (${snapshot.http_requests}) exceeds max_http_requests_per_cycle (${budgets.max_http_requests_per_cycle})`
    );
  }
  if (snapshot.wall_clock_seconds > budgets.max_wall_clock_seconds_per_cycle) {
    exceeded.push(
      `wall_clock_seconds (${snapshot.wall_clock_seconds}) exceeds max_wall_clock_seconds_per_cycle (${budgets.max_wall_clock_seconds_per_cycle})`
    );
  }
  if (snapshot.llm_calls > budgets.max_llm_calls_per_cycle) {
    exceeded.push(
      `llm_calls (${snapshot.llm_calls}) exceeds max_llm_calls_per_cycle (${budgets.max_llm_calls_per_cycle})`
    );
  }
  if (snapshot.embedding_calls > budgets.max_embedding_calls_per_cycle) {
    exceeded.push(
      `embedding_calls (${snapshot.embedding_calls}) exceeds max_embedding_calls_per_cycle (${budgets.max_embedding_calls_per_cycle})`
    );
  }
  if (snapshot.disk_delta_mb > budgets.max_disk_delta_mb_per_week) {
    exceeded.push(
      `disk_delta_mb (${snapshot.disk_delta_mb}) exceeds max_disk_delta_mb_per_week (${budgets.max_disk_delta_mb_per_week})`
    );
  }
  return {
    ok: exceeded.length === 0,
    exceeded,
    snapshot: { ...snapshot },
  };
}

export class DailyBudgetExceededError extends Error {
  readonly phase: "pre_flight" | "post_collection";
  readonly exceeded: string[];
  readonly snapshot: ResourceSnapshot;

  constructor(
    phase: "pre_flight" | "post_collection",
    exceeded: string[],
    snapshot: ResourceSnapshot
  ) {
    const label = phase === "pre_flight" ? "Pre-flight" : "Post-collection";
    super(`[budget_exceeded] ${label} budget exceeded: ${exceeded.join("; ")}.`);
    this.name = "DailyBudgetExceededError";
    this.phase = phase;
    this.exceeded = exceeded;
    this.snapshot = snapshot;
  }
}

export function evaluatePreFlightHttpBudget(
  currentSnapshot: ResourceSnapshot,
  plannedHttpRequests: number,
  budgets: ResourceBudgets
): ResourceBudgetCheckResult {
  const projected: ResourceSnapshot = {
    ...currentSnapshot,
    http_requests: currentSnapshot.http_requests + Math.max(0, Math.round(plannedHttpRequests)),
  };
  return checkResourceBudgets(projected, budgets);
}

export function createResourceTracker(options?: {
  trackedDir?: string;
  now?: () => Date;
  baselineBytes?: number;
}): ResourceTracker {
  const clock = options?.now ?? (() => new Date());
  const startedAtMs = clock().getTime();
  const trackedDir = options?.trackedDir ? path.resolve(options.trackedDir) : null;
  const baselineBytes =
    options?.baselineBytes !== undefined
      ? options.baselineBytes
      : trackedDir
        ? measureDirectoryBytes(trackedDir)
        : 0;

  let httpRequests = 0;
  let llmCalls = 0;
  let embeddingCalls = 0;

  const ensurePositiveInt = (count: number, label: string): number => {
    if (!Number.isFinite(count) || count < 0) {
      throw new Error(`${label} increment must be a non-negative finite number.`);
    }
    return Math.round(count);
  };

  const snapshot = (): ResourceSnapshot => {
    const elapsedSec = Math.max(0, (clock().getTime() - startedAtMs) / 1000);
    const currentBytes = trackedDir ? measureDirectoryBytes(trackedDir) : baselineBytes;
    const deltaMb = Math.max(0, currentBytes - baselineBytes) / (1024 * 1024);
    return {
      http_requests: httpRequests,
      wall_clock_seconds: Number(elapsedSec.toFixed(3)),
      llm_calls: llmCalls,
      embedding_calls: embeddingCalls,
      disk_delta_mb: Number(deltaMb.toFixed(4)),
    };
  };

  return {
    recordHttpRequests: (count = 1) => {
      httpRequests += ensurePositiveInt(count, "http_requests");
    },
    recordLlmCalls: (count = 1) => {
      llmCalls += ensurePositiveInt(count, "llm_calls");
    },
    recordEmbeddingCalls: (count = 1) => {
      embeddingCalls += ensurePositiveInt(count, "embedding_calls");
    },
    snapshot,
    checkBudgets: (budgets: ResourceBudgets) => checkResourceBudgets(snapshot(), budgets),
  };
}
