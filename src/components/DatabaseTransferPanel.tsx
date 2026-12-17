import { useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  GitMerge,
  RefreshCw,
  Upload,
} from "lucide-react";
import {
  mergeDatabaseAdditionsToFirestore,
  type ParameterSetDoc,
} from "../services/firestoreOasios";
import type {
  ExperimentSummary,
  ScenarioItem,
  SignalItem,
  ValidationRecord,
} from "../types";

export type TransferScope = "all" | "scenarios" | "signals";

interface DuplicateMatchEntry {
  incoming_id: string;
  matched_id: string;
  title: string;
  reason: string;
}

interface InvalidImportEntry {
  entity: string;
  id: string;
  title: string;
  reasons: string[];
}

interface MergeBucketSummary {
  incoming: number;
  to_import: number;
  duplicates_skipped: number;
  reused?: number;
  invalid_skipped: number;
}

interface MergePlanResponse {
  dry_run: boolean;
  bundle_meta: {
    format: string;
    version: string;
    exported_at: string | null;
    source_mode: string | null;
    scope: TransferScope;
  };
  summary: {
    signals: MergeBucketSummary;
    scenarios: MergeBucketSummary;
    experiments: MergeBucketSummary;
    parameter_sets: MergeBucketSummary;
    validation_records: MergeBucketSummary;
    total_new_records: number;
    total_duplicates_skipped: number;
    total_invalid_skipped: number;
  };
  duplicates: {
    signals: DuplicateMatchEntry[];
    scenarios: DuplicateMatchEntry[];
    experiments: DuplicateMatchEntry[];
    parameter_sets: DuplicateMatchEntry[];
  };
  invalid: InvalidImportEntry[];
  additions: {
    experiments: ExperimentSummary[];
    parameterSets: ParameterSetDoc[];
    scenarios: ScenarioItem[];
    validationRecords: ValidationRecord[];
    signals: SignalItem[];
  };
}

interface DatabaseTransferPanelProps {
  user: User | null;
  experiments: ExperimentSummary[];
  parameterSets: ParameterSetDoc[];
  scenarios: ScenarioItem[];
  signals: SignalItem[];
  validationRecords: ValidationRecord[];
  onRefresh: () => Promise<void>;
}

function triggerJsonDownload(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function DatabaseTransferPanel({
  user,
  experiments,
  parameterSets,
  scenarios,
  signals,
  validationRecords,
  onRefresh,
}: DatabaseTransferPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [exportScope, setExportScope] = useState<TransferScope>("all");
  const [importScope, setImportScope] = useState<TransferScope>("all");
  const [exportBusy, setExportBusy] = useState(false);

  const [selectedFilename, setSelectedFilename] = useState<string | null>(null);
  const [loadedBundle, setLoadedBundle] = useState<unknown | null>(null);
  const [previewPlan, setPreviewPlan] = useState<MergePlanResponse | null>(null);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [mergeBusy, setMergeBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mergeCompletedSummary, setMergeCompletedSummary] =
    useState<MergePlanResponse["summary"] | null>(null);
  const [showDuplicateDetails, setShowDuplicateDetails] = useState(false);

  async function handleExport() {
    setErrorMsg(null);
    setExportBusy(true);
    try {
      const dateStamp = new Date().toISOString().slice(0, 10);
      const filename = `oasios-db-${exportScope}-${dateStamp}.json`;

      if (!user) {
        const res = await fetch(`/api/database/export?scope=${exportScope}`);
        if (!res.ok) {
          throw new Error("Failed to export local database bundle.");
        }
        const bundle = (await res.json()) as Record<string, unknown>;
        triggerJsonDownload(filename, bundle);
        return;
      }

      const includeScenarios = exportScope === "all" || exportScope === "scenarios";
      const includeSignals = exportScope === "all" || exportScope === "signals";
      const exportedScenarios = includeScenarios ? scenarios : [];
      const referencedExpIds = new Set(exportedScenarios.map((s) => s.experiment_id));
      const referencedPsIds = new Set(exportedScenarios.map((s) => s.parameter_set_id));
      const referencedScIds = new Set(exportedScenarios.map((s) => s.id));

      const exportedExperiments = includeScenarios
        ? experiments.filter(
            (e) => referencedExpIds.has(e.id) || exportScope === "all"
          )
        : [];
      const exportedParamSets = includeScenarios
        ? parameterSets.filter(
            (ps) => referencedPsIds.has(ps.id) || exportScope === "all"
          )
        : [];
      const exportedValidations = includeScenarios
        ? validationRecords.filter((vr) => referencedScIds.has(vr.scenario_id))
        : [];
      const exportedSignals = includeSignals ? signals : [];

      const bundle = {
        format: "oasios-db-bundle",
        version: "1.0.0",
        exported_at: new Date().toISOString(),
        source_mode: "firestore",
        scope: exportScope,
        counts: {
          experiments: exportedExperiments.length,
          parameter_sets: exportedParamSets.length,
          scenarios: exportedScenarios.length,
          validation_records: exportedValidations.length,
          signals: exportedSignals.length,
          parameter_set_signals: 0,
          scenario_signals: 0,
        },
        experiments: exportedExperiments,
        parameterSets: exportedParamSets,
        scenarios: exportedScenarios,
        validationRecords: exportedValidations,
        signals: exportedSignals,
        parameterSetSignals: [],
        scenarioSignals: [],
      };
      triggerJsonDownload(filename, bundle);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Database export failed."
      );
    } finally {
      setExportBusy(false);
    }
  }

  async function runDryRunInspection(
    bundleObj: unknown,
    scopeOverride: TransferScope
  ) {
    setErrorMsg(null);
    setMergeCompletedSummary(null);
    setInspectBusy(true);
    try {
      const endpoint = user
        ? "/api/pipeline/prepare-database-merge"
        : "/api/database/import";
      const payload = user
        ? {
            existing: {
              experiments,
              parameterSets,
              scenarios,
              signals,
              validationRecords,
            },
            bundle: bundleObj,
            scope: scopeOverride,
            dry_run: true,
          }
        : {
            bundle: bundleObj,
            scope: scopeOverride,
            dry_run: true,
          };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as MergePlanResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to inspect imported bundle.");
      }
      setPreviewPlan(data);
    } catch (err) {
      setPreviewPlan(null);
      setErrorMsg(
        err instanceof Error ? err.message : "Could not inspect import file."
      );
    } finally {
      setInspectBusy(false);
    }
  }

  async function handleFileChange(file: File | null) {
    if (!file) return;
    setErrorMsg(null);
    setMergeCompletedSummary(null);
    setSelectedFilename(file.name);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      setLoadedBundle(parsed);
      await runDryRunInspection(parsed, importScope);
    } catch (err) {
      setLoadedBundle(null);
      setPreviewPlan(null);
      setErrorMsg(
        err instanceof Error
          ? `Invalid JSON file: ${err.message}`
          : "Selected file is not valid JSON."
      );
    }
  }

  async function handleScopeChange(nextScope: TransferScope) {
    setImportScope(nextScope);
    if (loadedBundle) {
      await runDryRunInspection(loadedBundle, nextScope);
    }
  }

  async function handleExecuteMerge() {
    if (!loadedBundle || !previewPlan) return;
    setErrorMsg(null);
    setMergeBusy(true);
    try {
      if (user) {
        const res = await fetch("/api/pipeline/prepare-database-merge", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            existing: {
              experiments,
              parameterSets,
              scenarios,
              signals,
              validationRecords,
            },
            bundle: loadedBundle,
            scope: importScope,
            dry_run: false,
          }),
        });
        const plan = (await res.json()) as MergePlanResponse & { error?: string };
        if (!res.ok) {
          throw new Error(plan.error || "Failed to validate merge payload.");
        }
        if (plan.summary.total_new_records > 0) {
          await mergeDatabaseAdditionsToFirestore(user.uid, plan.additions);
        }
        await onRefresh();
        setMergeCompletedSummary(plan.summary);
        setPreviewPlan(plan);
      } else {
        const res = await fetch("/api/database/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bundle: loadedBundle,
            scope: importScope,
            dry_run: false,
          }),
        });
        const plan = (await res.json()) as MergePlanResponse & { error?: string };
        if (!res.ok) {
          throw new Error(plan.error || "Database merge failed.");
        }
        await onRefresh();
        setMergeCompletedSummary(plan.summary);
        setPreviewPlan(plan);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Database merge failed."
      );
    } finally {
      setMergeBusy(false);
    }
  }

  function handleClearSelection() {
    setSelectedFilename(null);
    setLoadedBundle(null);
    setPreviewPlan(null);
    setMergeCompletedSummary(null);
    setErrorMsg(null);
    setShowDuplicateDetails(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  const totalDupEntries = previewPlan
    ? previewPlan.duplicates.signals.length + previewPlan.duplicates.scenarios.length
    : 0;

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Database className="h-4 w-4 text-indigo-600" />
            Database Export &amp; Deduplicating Merge
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Transfer scenarios, weak signals, experiments, and provenance links between OASIOS
            installations. Incoming records are dry-run checked against hashes, URLs, and
            trajectory fingerprints before merging.
          </p>
        </div>
        <span className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-600">
          Target: {user ? "Firestore Cloud Workspace" : "Local Server Store"}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Export Panel */}
        <div className="rounded-md border border-slate-200 bg-slate-50/60 p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-700">
              <Download className="h-3.5 w-3.5 text-indigo-600" />
              Export Bundle
            </h3>
            <span className="font-mono text-[11px] text-slate-500">
              {scenarios.length} scenarios · {signals.length} signals
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Packages a portable <span className="font-mono text-slate-800">oasios-db-bundle</span>{" "}
            JSON snapshot including linked experiments, parameter sets, and validation audits.
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select
              aria-label="Export scope"
              value={exportScope}
              onChange={(e) => setExportScope(e.target.value as TransferScope)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">Full Database (Scenarios + Signals)</option>
              <option value="scenarios">Scenarios &amp; Lineage Only</option>
              <option value="signals">Weak Signals Only</option>
            </select>

            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {exportBusy ? "Packaging..." : "Download JSON Backup"}
            </button>
          </div>
        </div>

        {/* Import & Dedup Panel */}
        <div className="rounded-md border border-slate-200 bg-slate-50/60 p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-700">
              <Upload className="h-3.5 w-3.5 text-indigo-600" />
              Import &amp; Check Duplicates
            </h3>
            {selectedFilename && (
              <button
                type="button"
                onClick={handleClearSelection}
                className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
              >
                Clear file
              </button>
            )}
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Select an exported bundle from another machine. Existing records are never overwritten;
            duplicates are skipped and signal provenance IDs remap automatically.
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
              className="hidden"
              id="oasios-db-import-input"
            />
            <label
              htmlFor="oasios-db-import-input"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100"
            >
              <FileJson className="h-3.5 w-3.5 text-indigo-600" />
              {selectedFilename ? selectedFilename : "Choose .json Bundle..."}
            </label>

            <select
              aria-label="Import merge scope"
              value={importScope}
              onChange={(e) => void handleScopeChange(e.target.value as TransferScope)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">Merge All Sections</option>
              <option value="scenarios">Merge Scenarios Only</option>
              <option value="signals">Merge Signals Only</option>
            </select>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="mt-4 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {inspectBusy && (
        <div className="mt-4 flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700">
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-indigo-600" />
          <span>Validating schemas and scanning target database for duplicates...</span>
        </div>
      )}

      {previewPlan && !inspectBusy && (
        <div className="mt-4 rounded-md border border-slate-200 bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-700">
              <span className="font-semibold text-slate-900">Merge Diff Preview</span>
              {previewPlan.bundle_meta.exported_at && (
                <span className="ml-2 font-mono text-[11px] text-slate-500">
                  exported {previewPlan.bundle_meta.exported_at.slice(0, 19).replace("T", " ")} (
                  {previewPlan.bundle_meta.source_mode ?? "unknown"})
                </span>
              )}
            </div>

            {mergeCompletedSummary ? (
              <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Merged {mergeCompletedSummary.scenarios.to_import} scenarios &amp;{" "}
                {mergeCompletedSummary.signals.to_import} signals (
                {mergeCompletedSummary.total_duplicates_skipped} duplicates skipped)
              </span>
            ) : (
              <button
                type="button"
                disabled={mergeBusy || previewPlan.summary.total_new_records === 0}
                onClick={() => void handleExecuteMerge()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
              >
                <GitMerge className="h-3.5 w-3.5" />
                {mergeBusy
                  ? "Merging..."
                  : previewPlan.summary.total_new_records === 0
                    ? "Everything Already Present"
                    : `Merge ${previewPlan.summary.scenarios.to_import} Scenarios & ${previewPlan.summary.signals.to_import} Signals`}
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-1.5 pr-3">Entity</th>
                  <th className="px-3 py-1.5 text-right">Incoming</th>
                  <th className="px-3 py-1.5 text-right">New to Merge</th>
                  <th className="px-3 py-1.5 text-right">Duplicates / Reused</th>
                  <th className="py-1.5 pl-3 text-right">Invalid Skipped</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-xs">
                {[
                  { label: "Weak Signals", row: previewPlan.summary.signals },
                  { label: "Scenarios", row: previewPlan.summary.scenarios },
                  { label: "Experiments", row: previewPlan.summary.experiments },
                  { label: "Parameter Sets", row: previewPlan.summary.parameter_sets },
                  { label: "Validation Records", row: previewPlan.summary.validation_records },
                ].map(({ label, row }) => (
                  <tr key={label}>
                    <td className="py-1.5 pr-3 font-sans font-medium text-slate-800">
                      {label}
                    </td>
                    <td className="px-3 py-1.5 text-right text-slate-600">
                      {row.incoming}
                    </td>
                    <td className="px-3 py-1.5 text-right font-semibold text-emerald-700">
                      +{row.to_import}
                    </td>
                    <td className="px-3 py-1.5 text-right text-amber-700">
                      {row.duplicates_skipped}
                    </td>
                    <td className="py-1.5 pl-3 text-right text-rose-700">
                      {row.invalid_skipped}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {(totalDupEntries > 0 || previewPlan.invalid.length > 0) && (
            <div className="mt-3 border-t border-slate-100 pt-2.5">
              <button
                type="button"
                onClick={() => setShowDuplicateDetails((prev) => !prev)}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
              >
                {showDuplicateDetails
                  ? "Hide duplicate & validation details"
                  : `Inspect ${totalDupEntries} duplicate matches${
                      previewPlan.invalid.length > 0
                        ? ` & ${previewPlan.invalid.length} rejected items`
                        : ""
                    }`}
              </button>

              {showDuplicateDetails && (
                <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto rounded border border-slate-200 bg-slate-50 p-2.5 text-[11px]">
                  {previewPlan.duplicates.scenarios.map((d, idx) => (
                    <div
                      key={`dup-sc-${d.incoming_id}-${idx}`}
                      className="flex items-start justify-between gap-2 border-b border-slate-200/70 pb-1 last:border-b-0"
                    >
                      <span className="font-medium text-slate-800">
                        [Scenario] {d.title}
                      </span>
                      <span className="shrink-0 font-mono text-amber-700">
                        {d.reason}
                      </span>
                    </div>
                  ))}
                  {previewPlan.duplicates.signals.map((d, idx) => (
                    <div
                      key={`dup-sig-${d.incoming_id}-${idx}`}
                      className="flex items-start justify-between gap-2 border-b border-slate-200/70 pb-1 last:border-b-0"
                    >
                      <span className="font-medium text-slate-800">
                        [Signal] {d.title}
                      </span>
                      <span className="shrink-0 font-mono text-amber-700">
                        {d.reason}
                      </span>
                    </div>
                  ))}
                  {previewPlan.invalid.map((inv, idx) => (
                    <div
                      key={`inv-${inv.entity}-${inv.id}-${idx}`}
                      className="border-b border-rose-200/70 pb-1 text-rose-800 last:border-b-0"
                    >
                      <span className="font-semibold">
                        [Rejected {inv.entity}] {inv.title}:
                      </span>{" "}
                      <span>{inv.reasons.join("; ")}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
