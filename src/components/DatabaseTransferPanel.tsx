import { useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  computeTransferContextFingerprint,
  describeTransferDestination,
  STORAGE_BOUNDARIES,
  TRANSFER_OMISSIONS,
} from "../utils/transferSafety";
import { ObsScrollRegion } from "./ui/ObservatoryPrimitives";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  FileJson,
  GitMerge,
  HardDrive,
  LogIn,
  LogOut,
  RefreshCw,
  Upload,
} from "lucide-react";
import {
  mergeDatabaseAdditionsToFirestore,
  saveSourceGovernanceOverrideDoc,
  upsertSyncedFeeds,
  type ParameterSetDoc,
} from "../services/firestoreOasios";
import type { StorageMode } from "../services/localWorkspaceStore";
import {
  buildFeedsBackup,
  buildSetupBundle,
  parseFeedsBackup,
  parseSetupBundle,
  partitionIncomingFeeds,
  type FeedBackupEntry,
  type ParsedSetupBundle,
} from "../utils/setupBackup";
import {
  buildSourceGovernanceBackup,
  parseSourceGovernanceBackup,
} from "../utils/sourceGovernanceBackup";
import type {
  ExperimentSummary,
  FeedSourceItem,
  ScenarioItem,
  SignalItem,
  SourceGovernanceOverride,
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
  authReady: boolean;
  authBusy: boolean;
  storageMode: StorageMode;
  cloudSyncBusy: "push" | "pull" | null;
  pendingCloudSync: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onToggleStorageMode: (next: StorageMode) => void;
  onPushToCloud: () => Promise<void>;
  onPullFromCloud: () => Promise<void>;
  experiments: ExperimentSummary[];
  parameterSets: ParameterSetDoc[];
  scenarios: ScenarioItem[];
  signals: SignalItem[];
  feeds?: FeedSourceItem[];
  sourceGovernanceOverrides?: SourceGovernanceOverride[];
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
  authReady,
  authBusy,
  storageMode,
  cloudSyncBusy,
  pendingCloudSync,
  onSignIn,
  onSignOut,
  onToggleStorageMode,
  onPushToCloud,
  onPullFromCloud,
  experiments,
  parameterSets,
  scenarios,
  signals,
  feeds = [],
  sourceGovernanceOverrides = [],
  validationRecords,
  onRefresh,
}: DatabaseTransferPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const setupImportInputRef = useRef<HTMLInputElement | null>(null);
  const feedsImportInputRef = useRef<HTMLInputElement | null>(null);
  const govImportInputRef = useRef<HTMLInputElement | null>(null);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [setupStatus, setSetupStatus] = useState<string | null>(null);
  const [setupPreview, setSetupPreview] = useState<{
    filename: string;
    parsed: ParsedSetupBundle;
    dbSummary: MergePlanResponse["summary"] | null;
    feedsToImport: FeedBackupEntry[];
    feedsDupSkipped: number;
  } | null>(null);
  const [exportScope, setExportScope] = useState<TransferScope>("all");
  const [importScope, setImportScope] = useState<TransferScope>("all");
  const [exportBusy, setExportBusy] = useState(false);

  const [selectedFilename, setSelectedFilename] = useState<string | null>(null);
  const [loadedBundle, setLoadedBundle] = useState<unknown | null>(null);
  const [loadedBundleMeta, setLoadedBundleMeta] = useState<{
    size: number;
    snippet: string;
  } | null>(null);
  const [previewPlan, setPreviewPlan] = useState<MergePlanResponse | null>(null);
  const [previewFingerprint, setPreviewFingerprint] = useState<string | null>(null);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [mergeBusy, setMergeBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mergeCompletedSummary, setMergeCompletedSummary] =
    useState<MergePlanResponse["summary"] | null>(null);
  const [showDuplicateDetails, setShowDuplicateDetails] = useState(false);

  const destinationInfo = describeTransferDestination(Boolean(user), storageMode);
  const destinationKey = `${user?.uid ?? "local-server"}:${storageMode}`;

  const currentFingerprint = useMemo(() => {
    if (!loadedBundleMeta) return null;
    return computeTransferContextFingerprint({
      destinationKey,
      scope: importScope,
      filename: selectedFilename,
      bundleSizeChars: loadedBundleMeta.size,
      bundleSnippet: loadedBundleMeta.snippet,
      existingIds: {
        experiments: experiments.map((e) => e.id),
        parameterSets: parameterSets.map((p) => p.id),
        scenarios: scenarios.map((s) => s.id),
        signals: signals.map((s) => s.id),
        validationRecords: validationRecords.map((v) => v.id),
      },
    });
  }, [
    destinationKey,
    importScope,
    selectedFilename,
    loadedBundleMeta,
    experiments,
    parameterSets,
    scenarios,
    signals,
    validationRecords,
  ]);

  const isPreviewStale =
    Boolean(previewPlan) &&
    !mergeCompletedSummary &&
    previewFingerprint !== null &&
    currentFingerprint !== null &&
    previewFingerprint !== currentFingerprint;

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

  async function buildCurrentDatabaseBundle(scope: TransferScope): Promise<Record<string, unknown>> {
    if (!user) {
      const res = await fetch(`/api/database/export?scope=${scope}`);
      if (!res.ok) {
        throw new Error("Failed to export local database bundle.");
      }
      return (await res.json()) as Record<string, unknown>;
    }
    const includeScenarios = scope === "all" || scope === "scenarios";
    const includeSignals = scope === "all" || scope === "signals";
    const exportedScenarios = includeScenarios ? scenarios : [];
    const referencedExpIds = new Set(exportedScenarios.map((s) => s.experiment_id));
    const referencedPsIds = new Set(exportedScenarios.map((s) => s.parameter_set_id));
    const referencedScIds = new Set(exportedScenarios.map((s) => s.id));

    const exportedExperiments = includeScenarios
      ? experiments.filter((e) => referencedExpIds.has(e.id) || scope === "all")
      : [];
    const exportedParamSets = includeScenarios
      ? parameterSets.filter((ps) => referencedPsIds.has(ps.id) || scope === "all")
      : [];
    const exportedValidations = includeScenarios
      ? validationRecords.filter((vr) => referencedScIds.has(vr.scenario_id))
      : [];
    const exportedSignals = includeSignals ? signals : [];

    return {
      format: "oasios-db-bundle",
      version: "1.0.0",
      exported_at: new Date().toISOString(),
      source_mode: "firestore",
      scope,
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
  }

  async function importFeedEntriesAdditive(entries: FeedBackupEntry[]): Promise<{
    imported: number;
    duplicates: number;
    failed: number;
  }> {
    const { toImport, duplicatesSkipped } = partitionIncomingFeeds(entries, feeds);
    let imported = 0;
    let failed = 0;
    const addedCloudFeeds: FeedSourceItem[] = [];

    for (const entry of toImport) {
      try {
        if (user) {
          const res = await fetch("/api/pipeline/register-feed", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: entry.name,
              url: entry.url,
              description: entry.description,
              category: entry.category,
              sync_now: false,
            }),
          });
          const json = (await res.json()) as { feed?: FeedSourceItem };
          if (!res.ok || !json.feed) {
            failed += 1;
            continue;
          }
          addedCloudFeeds.push({
            ...json.feed,
            enabled: entry.enabled !== false,
          });
          imported += 1;
        } else {
          const res = await fetch("/api/signals/feeds", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: entry.name,
              url: entry.url,
              description: entry.description,
              category: entry.category,
              sync_now: false,
            }),
          });
          const json = (await res.json()) as { feed?: FeedSourceItem };
          if (!res.ok || !json.feed) {
            failed += 1;
            continue;
          }
          if (entry.enabled === false) {
            await fetch(`/api/signals/feeds/${json.feed.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ enabled: false }),
            });
          }
          imported += 1;
        }
      } catch {
        failed += 1;
      }
    }

    if (user && addedCloudFeeds.length > 0) {
      const existingIds = new Set(feeds.map((f) => f.id));
      await upsertSyncedFeeds(user.uid, addedCloudFeeds, existingIds);
    }

    return { imported, duplicates: duplicatesSkipped, failed };
  }

  async function importGovernanceOverridesAdditive(overrides: SourceGovernanceOverride[]): Promise<{
    saved: number;
    failed: number;
  }> {
    let saved = 0;
    let failed = 0;
    for (const ov of overrides) {
      try {
        if (user) {
          await saveSourceGovernanceOverrideDoc(user.uid, ov);
          saved += 1;
        } else {
          const res = await fetch(`/api/signals/governance/${encodeURIComponent(ov.slug)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              review_status: ov.review_status,
              display_name: ov.display_name,
              license_terms: ov.license_terms,
              independence_group: ov.independence_group,
              editorial_note: ov.editorial_note,
            }),
          });
          if (!res.ok) failed += 1;
          else saved += 1;
        }
      } catch {
        failed += 1;
      }
    }
    return { saved, failed };
  }

  async function handleExportSetupBundle() {
    setSetupError(null);
    setSetupStatus(null);
    setSetupBusy(true);
    try {
      const db = await buildCurrentDatabaseBundle("all");
      const bundle = buildSetupBundle({
        database: db,
        feeds,
        sourceGovernanceOverrides,
      });
      const dateStamp = new Date().toISOString().slice(0, 10);
      triggerJsonDownload(`oasios-setup-bundle-${dateStamp}.json`, bundle);
      setSetupStatus(
        `Exported setup bundle: ${bundle.counts.scenarios} scenarios, ${bundle.counts.signals} signals, ${bundle.counts.feeds} feeds, and ${bundle.counts.source_governance_overrides} governance override(s).`,
      );
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : "Failed to export setup bundle.");
    } finally {
      setSetupBusy(false);
    }
  }

  async function handleSelectSetupBundle(file: File | null) {
    if (!file) return;
    setSetupError(null);
    setSetupStatus(null);
    setSetupPreview(null);
    setSetupBusy(true);
    try {
      const parsed = parseSetupBundle(await file.text());
      let dbSummary: MergePlanResponse["summary"] | null = null;
      if (parsed.database) {
        const endpoint = user
          ? "/api/pipeline/prepare-database-merge"
          : "/api/database/import";
        const body = user
          ? {
              existing: { experiments, parameterSets, scenarios, signals, validationRecords },
              bundle: parsed.database,
              scope: "all",
              dry_run: true,
            }
          : { bundle: parsed.database, scope: "all", dry_run: true };
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const plan = (await res.json()) as MergePlanResponse & { error?: string };
        if (!res.ok) {
          throw new Error(plan.error || "Failed to inspect database section of setup bundle.");
        }
        dbSummary = plan.summary;
      }
      const { toImport, duplicatesSkipped } = partitionIncomingFeeds(parsed.feeds, feeds);
      setSetupPreview({
        filename: file.name,
        parsed,
        dbSummary,
        feedsToImport: toImport,
        feedsDupSkipped: duplicatesSkipped,
      });
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : "Invalid setup bundle JSON.");
    } finally {
      setSetupBusy(false);
      if (setupImportInputRef.current) setupImportInputRef.current.value = "";
    }
  }

  async function handleCommitSetupBundle() {
    if (!setupPreview) return;
    setSetupError(null);
    setSetupStatus(null);
    setSetupBusy(true);
    try {
      const parts: string[] = [];
      if (setupPreview.parsed.database) {
        if (user) {
          const res = await fetch("/api/pipeline/prepare-database-merge", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              existing: { experiments, parameterSets, scenarios, signals, validationRecords },
              bundle: setupPreview.parsed.database,
              scope: "all",
              dry_run: false,
            }),
          });
          const plan = (await res.json()) as MergePlanResponse & { error?: string };
          if (!res.ok) throw new Error(plan.error || "Failed to merge database section.");
          if (plan.summary.total_new_records > 0) {
            await mergeDatabaseAdditionsToFirestore(user.uid, plan.additions);
          }
          parts.push(
            `${plan.summary.scenarios.to_import} scenarios & ${plan.summary.signals.to_import} signals merged (${plan.summary.total_duplicates_skipped} dup skipped)`,
          );
        } else {
          const res = await fetch("/api/database/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              bundle: setupPreview.parsed.database,
              scope: "all",
              dry_run: false,
            }),
          });
          const plan = (await res.json()) as MergePlanResponse & { error?: string };
          if (!res.ok) throw new Error(plan.error || "Failed to merge database section.");
          parts.push(
            `${plan.summary.scenarios.to_import} scenarios & ${plan.summary.signals.to_import} signals merged (${plan.summary.total_duplicates_skipped} dup skipped)`,
          );
        }
      }
      if (setupPreview.parsed.feeds.length > 0) {
        const fRes = await importFeedEntriesAdditive(setupPreview.parsed.feeds);
        parts.push(
          `${fRes.imported} feeds added (${fRes.duplicates} dup skipped${fRes.failed ? `, ${fRes.failed} failed` : ""})`,
        );
      }
      if (setupPreview.parsed.governanceOverrides.length > 0) {
        const gRes = await importGovernanceOverridesAdditive(setupPreview.parsed.governanceOverrides);
        parts.push(
          `${gRes.saved} governance overrides saved${gRes.failed ? ` (${gRes.failed} failed)` : ""}`,
        );
      }
      setSetupPreview(null);
      await onRefresh();
      setSetupStatus(
        parts.length > 0 ? `Setup import complete: ${parts.join("; ")}.` : "No sections to import.",
      );
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : "Setup import failed.");
    } finally {
      setSetupBusy(false);
    }
  }

  function handleQuickExportFeeds() {
    setSetupError(null);
    const payload = buildFeedsBackup(feeds, "all");
    triggerJsonDownload(`oasios-all-feeds-backup-${new Date().toISOString().slice(0, 10)}.json`, payload);
    setSetupStatus(`Exported all ${feeds.length} feed(s) to JSON backup.`);
  }

  async function handleQuickImportFeeds(file: File | null) {
    if (!file) return;
    setSetupError(null);
    setSetupStatus(null);
    setSetupBusy(true);
    try {
      const { entries, invalidCount } = parseFeedsBackup(await file.text());
      const res = await importFeedEntriesAdditive(entries);
      if (res.imported > 0) await onRefresh();
      setSetupStatus(
        `Feeds import: ${res.imported} added, ${res.duplicates} duplicate(s) skipped${invalidCount ? `, ${invalidCount} invalid` : ""}${res.failed ? `, ${res.failed} failed` : ""}.`,
      );
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : "Failed to import feeds JSON.");
    } finally {
      setSetupBusy(false);
      if (feedsImportInputRef.current) feedsImportInputRef.current.value = "";
    }
  }

  function handleQuickExportGovernance() {
    setSetupError(null);
    const payload = buildSourceGovernanceBackup(sourceGovernanceOverrides);
    triggerJsonDownload(
      `oasios-source-governance-backup-${new Date().toISOString().slice(0, 10)}.json`,
      payload,
    );
    setSetupStatus(
      `Exported ${payload.override_count} source governance override(s) to JSON backup.`,
    );
  }

  async function handleQuickImportGovernance(file: File | null) {
    if (!file) return;
    setSetupError(null);
    setSetupStatus(null);
    setSetupBusy(true);
    try {
      const parsed = parseSourceGovernanceBackup(await file.text());
      const res = await importGovernanceOverridesAdditive(parsed.overrides);
      if (res.saved > 0) await onRefresh();
      setSetupStatus(
        `Source governance import: ${res.saved} override(s) saved${parsed.skipped.length ? `, ${parsed.skipped.length} skipped` : ""}${res.failed ? `, ${res.failed} failed` : ""}.`,
      );
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : "Failed to import source governance JSON.");
    } finally {
      setSetupBusy(false);
      if (govImportInputRef.current) govImportInputRef.current.value = "";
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
    setPreviewPlan(null);
    setPreviewFingerprint(null);
    setSelectedFilename(file.name);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const meta = { size: text.length, snippet: text.slice(0, 240) };
      setLoadedBundle(parsed);
      setLoadedBundleMeta(meta);
      const fp = computeTransferContextFingerprint({
        destinationKey,
        scope: importScope,
        filename: file.name,
        bundleSizeChars: meta.size,
        bundleSnippet: meta.snippet,
        existingIds: {
          experiments: experiments.map((e) => e.id),
          parameterSets: parameterSets.map((p) => p.id),
          scenarios: scenarios.map((s) => s.id),
          signals: signals.map((s) => s.id),
          validationRecords: validationRecords.map((v) => v.id),
        },
      });
      await runDryRunInspection(parsed, importScope);
      setPreviewFingerprint(fp);
    } catch (err) {
      setLoadedBundle(null);
      setLoadedBundleMeta(null);
      setPreviewPlan(null);
      setPreviewFingerprint(null);
      setErrorMsg(
        err instanceof Error
          ? `Invalid JSON file: ${err.message}`
          : "Selected file is not valid JSON."
      );
    }
  }

  async function handleScopeChange(nextScope: TransferScope) {
    setImportScope(nextScope);
    setMergeCompletedSummary(null);
    setPreviewFingerprint(null);
    if (loadedBundle && loadedBundleMeta) {
      const fp = computeTransferContextFingerprint({
        destinationKey,
        scope: nextScope,
        filename: selectedFilename,
        bundleSizeChars: loadedBundleMeta.size,
        bundleSnippet: loadedBundleMeta.snippet,
        existingIds: {
          experiments: experiments.map((e) => e.id),
          parameterSets: parameterSets.map((p) => p.id),
          scenarios: scenarios.map((s) => s.id),
          signals: signals.map((s) => s.id),
          validationRecords: validationRecords.map((v) => v.id),
        },
      });
      await runDryRunInspection(loadedBundle, nextScope);
      setPreviewFingerprint(fp);
    }
  }

  async function handleExecuteMerge() {
    if (!loadedBundle || !previewPlan || isPreviewStale) return;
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
    setLoadedBundleMeta(null);
    setPreviewPlan(null);
    setPreviewFingerprint(null);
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
    <div className="space-y-5">
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Cloud className="h-4 w-4 text-teal-700" />
              Account &amp; Firebase Cloud Sync
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              {user
                ? "Choose whether changes stay exclusively in this browser (Local-First, zero Firestore calls) or mirror to Firestore (Cloud Sync). Manual Push and Pull let you synchronize on demand."
                : "Sign in with Google to unlock durable Local-First browser storage (IndexedDB) across reloads and optional Firestore cloud backup."}
            </p>
          </div>

          {authReady &&
            (user ? (
              <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
                <span className="max-w-[180px] truncate font-medium text-slate-700 whitespace-nowrap">
                  {user.displayName || user.email || "Workspace"}
                </span>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void onSignOut()}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-3 w-3" />
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void onSignIn()}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" />
                {authBusy ? "Signing in..." : "Sign in with Google"}
              </button>
            ))}
        </div>

        {authReady && user && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <div
              className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs"
              title="Choose Local-First (zero Firestore usage) or write-through Cloud Sync"
            >
              <button
                type="button"
                onClick={() => onToggleStorageMode("local")}
                className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-medium whitespace-nowrap shrink-0 transition ${
                  storageMode === "local"
                    ? "bg-white text-emerald-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <HardDrive className="h-3.5 w-3.5" />
                Local-First
              </button>
              <button
                type="button"
                onClick={() => onToggleStorageMode("cloud")}
                className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-medium whitespace-nowrap shrink-0 transition ${
                  storageMode === "cloud"
                    ? "bg-white text-teal-800 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <Cloud className="h-3.5 w-3.5" />
                Cloud Sync
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={cloudSyncBusy !== null}
                onClick={() => void onPushToCloud()}
                title="Upload new local records to Firestore (skips existing docs to save quota)"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <CloudUpload className="h-3.5 w-3.5 text-slate-500" />
                {cloudSyncBusy === "push"
                  ? "Pushing..."
                  : pendingCloudSync
                    ? "Push to Firestore*"
                    : "Push to Firestore"}
              </button>
              <button
                type="button"
                disabled={cloudSyncBusy !== null}
                onClick={() => void onPullFromCloud()}
                title="Replace local browser workspace with latest Firestore records"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <CloudDownload className="h-3.5 w-3.5 text-slate-500" />
                {cloudSyncBusy === "pull" ? "Pulling..." : "Pull from Firestore"}
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileJson className="h-4 w-4 text-teal-700" />
              Complete Setup Backup &amp; Restore
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Export or restore all major OASIOS JSON datasets from one place —{" "}
              <strong>signals &amp; scenarios</strong>, <strong>all RSS/API feeds</strong>, and{" "}
              <strong>source governance overrides</strong> — without switching pages.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={setupImportInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => void handleSelectSetupBundle(e.target.files?.[0] ?? null)}
              aria-label="Import complete OASIOS setup bundle JSON"
            />
            <button
              type="button"
              disabled={setupBusy}
              onClick={() => void handleExportSetupBundle()}
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {setupBusy ? "Working..." : "Export All Setup (1 Bundle)"}
            </button>
            <button
              type="button"
              disabled={setupBusy}
              onClick={() => setupImportInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5 text-teal-700" />
              Import Setup Bundle
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
            <div>
              <div className="font-semibold text-slate-800">Signal Feeds ({feeds.length})</div>
              <div className="text-[11px] text-slate-600">All built-in &amp; custom feeds</div>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                ref={feedsImportInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void handleQuickImportFeeds(e.target.files?.[0] ?? null)}
                aria-label="Import feeds JSON backup"
              />
              <button
                type="button"
                disabled={setupBusy || feeds.length === 0}
                onClick={handleQuickExportFeeds}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <Download className="h-3 w-3" />
                Export JSON
              </button>
              <button
                type="button"
                disabled={setupBusy}
                onClick={() => feedsImportInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <Upload className="h-3 w-3" />
                Import JSON
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs">
            <div>
              <div className="font-semibold text-slate-800">
                Source Governance ({sourceGovernanceOverrides.length})
              </div>
              <div className="text-[11px] text-slate-600">Verification &amp; license overrides</div>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                ref={govImportInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void handleQuickImportGovernance(e.target.files?.[0] ?? null)}
                aria-label="Import source governance overrides JSON backup"
              />
              <button
                type="button"
                disabled={setupBusy}
                onClick={handleQuickExportGovernance}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <Download className="h-3 w-3" />
                Export JSON
              </button>
              <button
                type="button"
                disabled={setupBusy}
                onClick={() => govImportInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <Upload className="h-3 w-3" />
                Import JSON
              </button>
            </div>
          </div>
        </div>

        {setupError && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
            <span>{setupError}</span>
          </div>
        )}
        {setupStatus && (
          <div
            role="status"
            className="mt-3 flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
          >
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
            <span>{setupStatus}</span>
          </div>
        )}
        {setupPreview && (
          <div className="mt-3 rounded-md border border-slate-200 bg-slate-50/60 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-900">
                Setup Bundle Preview · <span className="font-mono font-normal">{setupPreview.filename}</span>
                {setupPreview.parsed.appRevision && (
                  <span className="ml-2 font-mono text-[11px] text-slate-500">
                    v{setupPreview.parsed.appRevision}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={setupBusy}
                  onClick={() => setSetupPreview(null)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  Cancel (no changes)
                </button>
                <button
                  type="button"
                  disabled={setupBusy}
                  onClick={() => void handleCommitSetupBundle()}
                  className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <GitMerge className="h-3.5 w-3.5" />
                  {setupBusy ? "Importing..." : "Merge Setup Bundle"}
                </button>
              </div>
            </div>
            <ul className="mt-2 grid grid-cols-1 gap-1 font-mono text-[11px] text-slate-700 sm:grid-cols-3">
              <li>
                Database:{" "}
                {setupPreview.dbSummary
                  ? `+${setupPreview.dbSummary.scenarios.to_import} sc, +${setupPreview.dbSummary.signals.to_import} sig (${setupPreview.dbSummary.total_duplicates_skipped} dup)`
                  : "not included"}
              </li>
              <li>
                Feeds: +{setupPreview.feedsToImport.length} new ({setupPreview.feedsDupSkipped} dup
                {setupPreview.parsed.feedsInvalidCount
                  ? `, ${setupPreview.parsed.feedsInvalidCount} invalid`
                  : ""}
                )
              </li>
              <li>
                Governance: {setupPreview.parsed.governanceOverrides.length} override(s) to upsert
              </li>
            </ul>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Database className="h-4 w-4 text-teal-700" />
            Database Export &amp; Deduplicating Merge
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Transfer scenarios, weak signals, experiments, and provenance links between OASIOS
            installations. Incoming records are dry-run checked against hashes, URLs, and
            trajectory fingerprints before merging.
          </p>
        </div>
        <span className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-600">
          Target: {destinationInfo.label}
        </span>
      </div>
      <p className="mb-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11.5px] text-slate-700">
        <strong>Additive merge only (no replacement):</strong> {destinationInfo.detail} Canceling a
        preview leaves existing records untouched. Always download a backup before importing.
      </p>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Export Panel */}
        <div className="rounded-md border border-slate-200 bg-slate-50/60 p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-700">
              <Download className="h-3.5 w-3.5 text-teal-700" />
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
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
            >
              <option value="all">Full Database (Scenarios + Signals)</option>
              <option value="scenarios">Scenarios &amp; Lineage Only</option>
              <option value="signals">Weak Signals Only</option>
            </select>

            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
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
              <Upload className="h-3.5 w-3.5 text-teal-700" />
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
              <FileJson className="h-3.5 w-3.5 text-teal-700" />
              {selectedFilename ? selectedFilename : "Choose .json Bundle..."}
            </label>

            <select
              aria-label="Import merge scope"
              value={importScope}
              onChange={(e) => void handleScopeChange(e.target.value as TransferScope)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
            >
              <option value="all">Merge All Sections</option>
              <option value="scenarios">Merge Scenarios Only</option>
              <option value="signals">Merge Signals Only</option>
            </select>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {inspectBusy && (
        <div
          role="status"
          className="mt-4 flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700"
        >
          <RefreshCw aria-hidden="true" className="h-3.5 w-3.5 animate-spin text-teal-700" />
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
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel (no changes)
                </button>
                <button
                  type="button"
                  disabled={mergeBusy || isPreviewStale || previewPlan.summary.total_new_records === 0}
                  onClick={() => void handleExecuteMerge()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 cursor-pointer"
                >
                  <GitMerge className="h-3.5 w-3.5" />
                  {mergeBusy
                    ? "Merging..."
                    : isPreviewStale
                      ? "Preview Stale — Re-check"
                      : previewPlan.summary.total_new_records === 0
                        ? "Everything Already Present"
                        : `Merge ${previewPlan.summary.scenarios.to_import} Scenarios & ${previewPlan.summary.signals.to_import} Signals`}
                </button>
              </div>
            )}
          </div>

          {isPreviewStale && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              <span>
                Workspace records, scope, or destination changed since this preview ran. Re-run dry-run inspection before committing.
              </span>
              <button
                type="button"
                onClick={() => void handleScopeChange(importScope)}
                className="rounded border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-950 hover:bg-amber-100 cursor-pointer"
              >
                Re-run preview
              </button>
            </div>
          )}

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
                className="text-xs font-medium text-teal-700 hover:text-teal-900"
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
      <div className="mt-4 rounded-md border border-slate-200 bg-slate-50/60 p-4 text-xs">
        <div className="font-semibold text-slate-900">
          Omitted from workspace JSON backup/merge
        </div>
        <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[11.5px] text-slate-600">
          {TRANSFER_OMISSIONS.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">
          Storage Boundaries &amp; Recovery Guide
        </h2>
        <p className="mt-1 text-xs text-slate-600">
          OASIOS keeps five separate storage layers. No automatic migration or background sync crosses these boundaries.
        </p>
        <ObsScrollRegion label="Storage boundaries and recovery table" className="mt-3">
          <table className="obs-density-table w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wider text-slate-600">
                <th className="py-2 pr-3 font-semibold">Store</th>
                <th className="px-3 py-2 font-semibold">Location</th>
                <th className="px-3 py-2 font-semibold">In JSON Backup</th>
                <th className="py-2 pl-3 font-semibold">Recovery Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {STORAGE_BOUNDARIES.map((b) => (
                <tr key={b.id}>
                  <td className="py-2 pr-3 font-medium text-slate-900 whitespace-nowrap">
                    {b.label}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-slate-700">
                    {b.location}
                  </td>
                  <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                    {b.includedInJsonBackup}
                  </td>
                  <td className="py-2 pl-3 text-slate-600">{b.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ObsScrollRegion>
      </section>
    </div>
  );
}
