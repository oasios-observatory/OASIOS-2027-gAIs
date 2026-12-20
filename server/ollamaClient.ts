import fs from "node:fs";
import path from "node:path";

export interface OllamaRuntimeConfig {
  provider: string;
  host: string;
  pipeline_default_model: string;
  config_default_model: string;
  timeout_seconds: number;
  retries: number;
  temperature: number;
  top_p: number;
  context_length: number;
  config_source: string;
}

export interface OllamaInstalledModel {
  name: string;
  model: string;
  size_bytes: number | null;
  size_label: string | null;
  parameter_size: string | null;
  quantization_level: string | null;
  family: string | null;
  modified_at: string | null;
  digest: string | null;
}

export interface OllamaDiscoveryResult {
  available: boolean;
  host: string;
  version: string | null;
  checked_at: string;
  error: string | null;
  configured_defaults: {
    pipeline_default: string;
    config_model: string;
    config_source: string;
    temperature: number;
  };
  models: OllamaInstalledModel[];
}

export function sanitizeLlmTemperature(value: unknown, fallback = 0.85): number {
  const safeFallback =
    typeof fallback === "number" && Number.isFinite(fallback)
      ? Math.max(0, Math.min(2, Math.round(fallback * 100) / 100))
      : 0.85;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return safeFallback;
  }
  return Math.max(0, Math.min(2, Math.round(value * 100) / 100));
}

function readJsonFile(filePath: string): Record<string, unknown> {
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function resolveOllamaConfig(): OllamaRuntimeConfig {
  const root = process.cwd();
  const ollamaCfg = readJsonFile(path.join(root, "config", "ollama.json"));

  const provider =
    (typeof ollamaCfg.provider === "string" && ollamaCfg.provider.trim()) || "ollama";

  const rawHost =
    (typeof process.env.OLLAMA_HOST === "string" && process.env.OLLAMA_HOST.trim()) ||
    (typeof ollamaCfg.host === "string" && ollamaCfg.host.trim()) ||
    "http://localhost:11434";

  const host = rawHost.replace(/\/+$/, "");

  const unifiedModel =
    (typeof ollamaCfg.model === "string" && ollamaCfg.model.trim()) ||
    (typeof ollamaCfg.default_model === "string" && ollamaCfg.default_model.trim()) ||
    "Gemma3:4b";

  const timeoutSec =
    typeof ollamaCfg.timeout === "number" && Number.isFinite(ollamaCfg.timeout)
      ? Math.max(10, Math.min(600, Math.trunc(ollamaCfg.timeout)))
      : 450;
  const retries =
    typeof ollamaCfg.retries === "number" && Number.isFinite(ollamaCfg.retries)
      ? Math.max(0, Math.min(10, Math.trunc(ollamaCfg.retries)))
      : 3;
  const temperature =
    typeof ollamaCfg.temperature === "number" && Number.isFinite(ollamaCfg.temperature)
      ? ollamaCfg.temperature
      : 0.85;
  const topP =
    typeof ollamaCfg.top_p === "number" && Number.isFinite(ollamaCfg.top_p)
      ? ollamaCfg.top_p
      : 0.95;
  const contextLength =
    typeof ollamaCfg.context_length === "number" && Number.isFinite(ollamaCfg.context_length)
      ? Math.max(512, Math.trunc(ollamaCfg.context_length))
      : 4096;

  return {
    provider,
    host,
    pipeline_default_model: unifiedModel,
    config_default_model: unifiedModel,
    timeout_seconds: timeoutSec,
    retries,
    temperature,
    top_p: topP,
    context_length: contextLength,
    config_source: "config/ollama.json",
  };
}

function formatByteSize(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return null;
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${Math.round(mb)} MB`;
  return `${bytes} B`;
}

interface RawOllamaTagItem {
  name?: unknown;
  model?: unknown;
  size?: unknown;
  modified_at?: unknown;
  digest?: unknown;
  details?: {
    parameter_size?: unknown;
    quantization_level?: unknown;
    family?: unknown;
  };
}

export async function discoverInstalledOllamaModels(
  timeoutMs = 2500
): Promise<OllamaDiscoveryResult> {
  const cfg = resolveOllamaConfig();
  const checkedAt = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const [tagsRes, versionRes] = await Promise.all([
      fetch(`${cfg.host}/api/tags`, {
        method: "GET",
        signal: controller.signal,
      }),
      fetch(`${cfg.host}/api/version`, {
        method: "GET",
        signal: controller.signal,
      }).catch(() => null),
    ]);

    if (!tagsRes.ok) {
      return {
        available: false,
        host: cfg.host,
        version: null,
        checked_at: checkedAt,
        error: `Ollama responded with HTTP ${tagsRes.status} at ${cfg.host}/api/tags.`,
        configured_defaults: {
          pipeline_default: cfg.pipeline_default_model,
          config_model: cfg.config_default_model,
          config_source: cfg.config_source,
          temperature: cfg.temperature,
        },
        models: [],
      };
    }

    const tagsJson = (await tagsRes.json()) as { models?: RawOllamaTagItem[] };
    let version: string | null = null;
    if (versionRes && versionRes.ok) {
      try {
        const verJson = (await versionRes.json()) as { version?: unknown };
        if (typeof verJson.version === "string" && verJson.version.trim()) {
          version = verJson.version.trim();
        }
      } catch {
        version = null;
      }
    }

    const rawList = Array.isArray(tagsJson?.models) ? tagsJson.models : [];
    const seen = new Set<string>();
    const models: OllamaInstalledModel[] = [];

    for (const item of rawList) {
      const name =
        typeof item?.name === "string" && item.name.trim()
          ? item.name.trim()
          : typeof item?.model === "string" && item.model.trim()
          ? item.model.trim()
          : "";
      if (!name || seen.has(name)) continue;
      seen.add(name);

      const modelId =
        typeof item?.model === "string" && item.model.trim() ? item.model.trim() : name;
      const sizeBytes =
        typeof item?.size === "number" && Number.isFinite(item.size) ? item.size : null;
      const details = item?.details && typeof item.details === "object" ? item.details : undefined;

      models.push({
        name,
        model: modelId,
        size_bytes: sizeBytes,
        size_label: formatByteSize(sizeBytes),
        parameter_size:
          typeof details?.parameter_size === "string" && details.parameter_size.trim()
            ? details.parameter_size.trim()
            : null,
        quantization_level:
          typeof details?.quantization_level === "string" && details.quantization_level.trim()
            ? details.quantization_level.trim()
            : null,
        family:
          typeof details?.family === "string" && details.family.trim()
            ? details.family.trim()
            : null,
        modified_at:
          typeof item?.modified_at === "string" && item.modified_at.trim()
            ? item.modified_at.trim()
            : null,
        digest:
          typeof item?.digest === "string" && item.digest.trim()
            ? item.digest.trim()
            : null,
      });
    }

    models.sort((a, b) => a.name.localeCompare(b.name));

    return {
      available: true,
      host: cfg.host,
      version,
      checked_at: checkedAt,
      error: null,
      configured_defaults: {
        pipeline_default: cfg.pipeline_default_model,
        config_model: cfg.config_default_model,
        config_source: cfg.config_source,
        temperature: cfg.temperature,
      },
      models,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isAbort = err instanceof Error && err.name === "AbortError";
    const friendlyError = isAbort
      ? `Timed out reaching Ollama at ${cfg.host}. Start Ollama locally with "ollama serve".`
      : `Ollama is not reachable at ${cfg.host} (${rawMsg}). Start it locally with "ollama serve".`;

    return {
      available: false,
      host: cfg.host,
      version: null,
      checked_at: checkedAt,
      error: friendlyError,
      configured_defaults: {
        pipeline_default: cfg.pipeline_default_model,
        config_model: cfg.config_default_model,
        config_source: cfg.config_source,
        temperature: cfg.temperature,
      },
      models: [],
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function getInstalledOllamaModelDigest(
  modelName: string,
  timeoutMs = 1500
): Promise<{
  reachable: boolean;
  digest: string | null;
  error: string | null;
}> {
  const cfg = resolveOllamaConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.host}/api/tags`, {
      method: "GET",
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        reachable: false,
        digest: null,
        error: `Ollama /api/tags responded with HTTP ${res.status} at ${cfg.host}.`,
      };
    }
    const json = (await res.json()) as { models?: RawOllamaTagItem[] };
    const list = Array.isArray(json?.models) ? json.models : [];
    const targetLower = modelName.trim().toLowerCase();
    const matched = list.find((item) => {
      const n = typeof item?.name === "string" ? item.name.trim().toLowerCase() : "";
      const m = typeof item?.model === "string" ? item.model.trim().toLowerCase() : "";
      return (
        n === targetLower ||
        m === targetLower ||
        n === `${targetLower}:latest` ||
        m === `${targetLower}:latest`
      );
    });
    const digest =
      typeof matched?.digest === "string" && matched.digest.trim()
        ? matched.digest.trim()
        : null;
    return {
      reachable: true,
      digest,
      error: null,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      reachable: false,
      digest: null,
      error: isAbort
        ? `Timed out probing Ollama /api/tags at ${cfg.host} after ${timeoutMs}ms.`
        : `Ollama unreachable at ${cfg.host}: ${rawMsg}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function isOllamaReachable(timeoutMs = 1200): Promise<boolean> {
  const cfg = resolveOllamaConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.host}/api/version`, {
      method: "GET",
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
