import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Cpu, RefreshCw, AlertCircle } from "lucide-react";
import type { OllamaDiscoveryResult, OllamaInstalledModel } from "../types";

function formatModelLabel(m: OllamaInstalledModel): string {
  const details = [m.size_label, m.parameter_size, m.quantization_level].filter(Boolean);
  return details.length > 0 ? `${m.name} (${details.join(" · ")})` : m.name;
}

export function OllamaModelSelector({
  useOllama,
  onToggleUseOllama,
  selectedModel,
  onSelectModel,
  temperature,
  onChangeTemperature,
  checkboxLabel = "Attempt local Ollama inference (fallback: oasios-deterministic-template-v2)",
  accent = "indigo",
}: {
  useOllama: boolean;
  onToggleUseOllama: (next: boolean) => void;
  selectedModel: string;
  onSelectModel: (model: string) => void;
  temperature?: number;
  onChangeTemperature?: (temperature: number) => void;
  checkboxLabel?: string;
  accent?: "indigo" | "amber" | "violet";
}) {
  const [checking, setChecking] = useState(false);
  const [discovery, setDiscovery] = useState<OllamaDiscoveryResult | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [showInstalledList, setShowInstalledList] = useState(false);

  const checkOllama = useCallback(
    async (autoPickIfMissing = false) => {
      setChecking(true);
      setFetchError(null);
      try {
        const res = await fetch("/api/ollama/models");
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} checking Ollama models`);
        }
        const data = (await res.json()) as OllamaDiscoveryResult;
        setDiscovery(data);

        if (autoPickIfMissing && data.available && data.models.length > 0) {
          const installedNames = new Set(data.models.map((m) => m.name));
          if (!installedNames.has(selectedModel)) {
            const preferred = [
              data.configured_defaults.pipeline_default,
              data.configured_defaults.config_model,
              data.models[0].name,
            ].find((candidate) => installedNames.has(candidate));
            if (preferred) {
              onSelectModel(preferred);
            }
          }
        }
      } catch (err) {
        setFetchError(
          err instanceof Error ? err.message : "Failed to query /api/ollama/models"
        );
      } finally {
        setChecking(false);
      }
    },
    [onSelectModel, selectedModel]
  );

  useEffect(() => {
    void checkOllama(true);
    // Run initial Ollama probe on mount only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const installedModels = discovery?.models ?? [];
  const installedSet = new Set(installedModels.map((m) => m.name));
  const fallbackPresets = [
    {
      name:
        discovery?.configured_defaults.pipeline_default ??
        discovery?.configured_defaults.config_model ??
        "qwen2.5:3b",
      note: discovery?.configured_defaults.config_source ?? "config/ollama.json",
    },
    { name: "Gemma3:4b", note: "calibrated" },
  ].filter(
    (item, idx, arr) =>
      arr.findIndex((other) => other.name === item.name) === idx &&
      !installedSet.has(item.name)
  );

  const selectedInstalled = installedModels.find((m) => m.name === selectedModel) ?? null;

  const focusBorder =
    accent === "amber"
      ? "focus:border-amber-500"
      : accent === "violet"
      ? "focus:border-violet-500"
      : "focus:border-indigo-500";
  const accentText =
    accent === "amber"
      ? "text-amber-700"
      : accent === "violet"
      ? "text-violet-700"
      : "text-indigo-700";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={useOllama}
            onChange={(e) => onToggleUseOllama(e.target.checked)}
            className="rounded border-slate-300"
          />
          {checkboxLabel}
        </label>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-slate-500">Ollama Model:</span>
          <select
            value={selectedModel}
            onChange={(e) => onSelectModel(e.target.value)}
            className={`rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 focus:outline-none ${focusBorder}`}
          >
            {installedModels.length > 0 && (
              <optgroup
                label={`Installed in Ollama (${installedModels.length})`}
              >
                {installedModels.map((m) => (
                  <option key={m.name} value={m.name}>
                    {formatModelLabel(m)}
                  </option>
                ))}
              </optgroup>
            )}
            {fallbackPresets.length > 0 && (
              <optgroup
                label={
                  installedModels.length > 0
                    ? "Configured Presets (not installed locally)"
                    : "Configured Presets"
                }
              >
                {fallbackPresets.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} ({p.note})
                  </option>
                ))}
              </optgroup>
            )}
            {!installedSet.has(selectedModel) &&
              !fallbackPresets.some((p) => p.name === selectedModel) && (
                <option value={selectedModel}>{selectedModel}</option>
              )}
          </select>

          <button
            type="button"
            onClick={() => void checkOllama(true)}
            disabled={checking}
            title="Check installed LLMs via local Ollama /api/tags"
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${checking ? "animate-spin" : ""}`} />
            {checking ? "Checking..." : "Check Installed"}
          </button>

          {typeof temperature === "number" && onChangeTemperature && (
            <label
              className={`inline-flex items-center gap-1.5 text-xs ${
                useOllama ? "text-slate-600" : "text-slate-400"
              }`}
              title="Sampling temperature sent to Ollama (0.0 = strict/low-variance, 0.7 = balanced default, 1.5 = creative). Ignored during deterministic fallback."
            >
              <span>Temp:</span>
              <input
                type="number"
                min={0}
                max={1.5}
                step={0.1}
                disabled={!useOllama}
                value={temperature}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (Number.isFinite(next)) {
                    onChangeTemperature(
                      Math.max(0, Math.min(1.5, Math.round(next * 100) / 100))
                    );
                  }
                }}
                className={`w-16 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] tabular-nums text-slate-800 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 ${focusBorder}`}
              />
            </label>
          )}

          {installedModels.length > 0 && (
            <button
              type="button"
              onClick={() => setShowInstalledList((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium hover:bg-slate-100 ${accentText}`}
            >
              <Cpu className="h-3 w-3" />
              {showInstalledList
                ? "Hide Models"
                : `Browse (${installedModels.length})`}
            </button>
          )}
        </div>
      </div>

      {/* Ollama Discovery Result Summary */}
      {(discovery || fetchError) && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {fetchError ? (
            <span className="inline-flex items-center gap-1 text-rose-700">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              {fetchError}
            </span>
          ) : discovery?.available ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>
                Ollama{discovery.version ? ` v${discovery.version}` : ""} ready at{" "}
                <code className="font-mono">{discovery.host}</code> ·{" "}
                {installedModels.length === 0
                  ? "0 models installed (run: ollama pull qwen2.5:3b)"
                  : `${installedModels.length} installed model${
                      installedModels.length === 1 ? "" : "s"
                    }`}
              </span>
              {selectedInstalled && useOllama && (
                <span className="font-mono text-slate-600">
                  · selected: {formatModelLabel(selectedInstalled)}
                  {typeof temperature === "number"
                    ? ` · T=${Number.isInteger(temperature * 10) ? temperature.toFixed(1) : temperature.toFixed(2)}`
                    : ""}
                </span>
              )}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-slate-500">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>
                {discovery?.error ??
                  `Ollama not detected at ${discovery?.host ?? "http://localhost:11434"}.`}
                {!useOllama
                  ? " Deterministic synthesis is active."
                  : " Runs will fall back to oasios-deterministic-template-v2 until Ollama is started."}
              </span>
            </span>
          )}
        </div>
      )}

      {/* Expandable Installed Model Inspector & Quick Picker */}
      {showInstalledList && installedModels.length > 0 && (
        <div className="rounded border border-slate-200 bg-slate-50 p-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-700">
            <span>
              Installed Ollama Models ({discovery?.host}) — click a model to select it
            </span>
            {!useOllama && (
              <span className="text-amber-700">
                Selecting a model enables local Ollama inference
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {installedModels.map((m) => {
              const isSelected = m.name === selectedModel;
              return (
                <button
                  key={m.name}
                  type="button"
                  onClick={() => {
                    onSelectModel(m.name);
                    if (!useOllama) onToggleUseOllama(true);
                  }}
                  className={`flex flex-col items-start rounded border px-2.5 py-1.5 text-left transition ${
                    isSelected
                      ? accent === "amber"
                        ? "border-amber-500 bg-amber-50 text-amber-950"
                        : "border-indigo-500 bg-indigo-50 text-indigo-950"
                      : "border-slate-200 bg-white text-slate-800 hover:border-slate-300"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="truncate font-mono text-[11px] font-semibold">
                      {m.name}
                    </span>
                    {m.size_label && (
                      <span className="shrink-0 font-mono text-[10px] text-slate-500">
                        {m.size_label}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                    {[m.family, m.parameter_size, m.quantization_level]
                      .filter(Boolean)
                      .join(" · ") || "local GGUF model"}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
