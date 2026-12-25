import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from "lucide-react";
import {
  buildSourceGovernanceBackup,
  normalizeGovernanceSlug,
  parseSourceGovernanceBackup,
  type ParsedGovernanceBackup,
} from "../utils/sourceGovernanceBackup";
import {
  deleteSourceGovernanceOverrideDoc,
  saveSourceGovernanceOverrideDoc,
} from "../services/firestoreOasios";
import {
  getStatusWeightLabel,
  SOURCE_GOVERNANCE_GROUPS,
  SOURCE_REVIEW_STATUS_CATALOG,
  UNVERIFIED_STATUS_SET,
} from "../constants/sourceGovernance";
import type {
  AnalysisSuiteData,
  FeedSourceItem,
  SignalItem,
  SourceGovernanceOverride,
  SourceReviewStatus,
} from "../types";

const STATUS_GROUPS = SOURCE_GOVERNANCE_GROUPS.map((group) => ({
  label: group.label,
  options: SOURCE_REVIEW_STATUS_CATALOG.filter((s) => s.group === group.key),
}));

const UNVERIFIED_STATUSES = UNVERIFIED_STATUS_SET;

const normalizeSlugClient = normalizeGovernanceSlug;

function getWeightLabel(status: SourceReviewStatus): string {
  return getStatusWeightLabel(status);
}

interface BuiltinRegistryEntry {
  source_name: string;
  display_name: string;
  license_terms: string;
  review_status: SourceReviewStatus;
  independence_group: string;
  editorial_note: string;
}

interface DraftRow {
  review_status: SourceReviewStatus;
  license_terms: string;
  independence_group: string;
  editorial_note: string;
}

interface MergedSourceRow {
  slug: string;
  display_name: string;
  signal_count: number;
  share_pct: number;
  base_status: SourceReviewStatus;
  review_status: SourceReviewStatus;
  license_terms: string;
  independence_group: string;
  editorial_note: string;
  is_override: boolean;
  verified_at?: string;
}

export function SourceGovernancePanel({
  user,
  signals,
  feeds,
  overrides,
  signalAnalysis,
  onRefresh,
  expanded,
  onToggleExpanded,
}: {
  user: User | null;
  signals: SignalItem[];
  feeds: FeedSourceItem[];
  overrides: SourceGovernanceOverride[];
  signalAnalysis?: AnalysisSuiteData["signal_analysis"] | null;
  onRefresh: () => Promise<void>;
  expanded: boolean;
  onToggleExpanded: () => void;
}) {
  const [builtinEntries, setBuiltinEntries] = useState<BuiltinRegistryEntry[]>([]);
  const [localOverrides, setLocalOverrides] = useState<SourceGovernanceOverride[]>(overrides);
  const [rowFilter, setRowFilter] = useState<"all" | "unverified" | "overridden">("all");
  const [search, setSearch] = useState("");
  const [drafts, setDrafts] = useState<Record<string, DraftRow>>({});
  const [expandedMetaSlug, setExpandedMetaSlug] = useState<string | null>(null);
  const [savingSlug, setSavingSlug] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null
  );

  // Add / verify arbitrary source slug
  const [newSlug, setNewSlug] = useState("");
  const [newStatus, setNewStatus] = useState<SourceReviewStatus>("community_curated");
  const [newLicense, setNewLicense] = useState("");
  const [newNote, setNewNote] = useState("");
  const [addingSource, setAddingSource] = useState(false);

  // Backup export/import
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    parsed: ParsedGovernanceBackup;
  } | null>(null);
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    setLocalOverrides(overrides);
  }, [overrides]);

  useEffect(() => {
    let active = true;
    fetch("/api/signals/governance")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (Array.isArray(data.builtin_entries)) {
          setBuiltinEntries(data.builtin_entries as BuiltinRegistryEntry[]);
        }
        if (!user && Array.isArray(data.overrides)) {
          setLocalOverrides(data.overrides as SourceGovernanceOverride[]);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user]);

  const mergedRows = useMemo<MergedSourceRow[]>(() => {
    const builtinMap = new Map<string, BuiltinRegistryEntry>();
    for (const entry of builtinEntries) {
      builtinMap.set(normalizeSlugClient(entry.source_name), entry);
    }

    const overrideMap = new Map<string, SourceGovernanceOverride>();
    for (const ov of localOverrides) {
      overrideMap.set(normalizeSlugClient(ov.slug), ov);
    }

    const counts = new Map<string, number>();
    const slugSet = new Set<string>();
    const feedNames = new Map<string, string>();

    for (const slug of builtinMap.keys()) slugSet.add(slug);
    for (const feed of feeds) {
      const slug = normalizeSlugClient(feed.source_slug ?? feed.name);
      slugSet.add(slug);
      if (!feedNames.has(slug)) feedNames.set(slug, feed.name);
    }
    for (const sig of signals) {
      const slug = normalizeSlugClient(sig.source_name);
      slugSet.add(slug);
      counts.set(slug, (counts.get(slug) ?? 0) + 1);
    }
    for (const slug of overrideMap.keys()) slugSet.add(slug);

    const totalSignals = signals.length || 1;
    const rows: MergedSourceRow[] = [];

    for (const slug of slugSet) {
      if (!slug || slug === "unknown") continue;
      const base = builtinMap.get(slug);
      const ov = overrideMap.get(slug);
      const baseStatus: SourceReviewStatus = base?.review_status ?? "unverified_external";
      const effectiveStatus: SourceReviewStatus = ov?.review_status ?? baseStatus;
      const count = counts.get(slug) ?? 0;

      rows.push({
        slug,
        display_name: ov?.display_name || base?.display_name || feedNames.get(slug) || slug,
        signal_count: count,
        share_pct: signals.length > 0 ? Math.round((count / totalSignals) * 1000) / 10 : 0,
        base_status: baseStatus,
        review_status: effectiveStatus,
        license_terms:
          ov?.license_terms ||
          base?.license_terms ||
          "Unverified External Feed (Verify License/ToS Before Sync)",
        independence_group:
          ov?.independence_group || base?.independence_group || `external_${slug}`,
        editorial_note:
          ov?.editorial_note !== undefined
            ? ov.editorial_note
            : base?.editorial_note ||
              "Custom or unrecognized source; license and independence unverified.",
        is_override: Boolean(ov),
        verified_at: ov?.verified_at,
      });
    }

    return rows.sort((a, b) => {
      if (b.signal_count !== a.signal_count) return b.signal_count - a.signal_count;
      const aUnv = UNVERIFIED_STATUSES.has(a.review_status) ? 0 : 1;
      const bUnv = UNVERIFIED_STATUSES.has(b.review_status) ? 0 : 1;
      if (aUnv !== bUnv) return aUnv - bUnv;
      return a.slug.localeCompare(b.slug);
    });
  }, [builtinEntries, feeds, localOverrides, signals]);

  const unverifiedStats = useMemo(() => {
    const total = signals.length;
    const unverifiedCount = mergedRows
      .filter((r) => UNVERIFIED_STATUSES.has(r.review_status))
      .reduce((acc, r) => acc + r.signal_count, 0);
    const sharePct = total > 0 ? Math.round((unverifiedCount / total) * 1000) / 10 : 0;
    const overriddenCount = mergedRows.filter((r) => r.is_override).length;
    return { total, unverifiedCount, sharePct, overriddenCount };
  }, [mergedRows, signals.length]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedRows.filter((row) => {
      if (rowFilter === "unverified" && !UNVERIFIED_STATUSES.has(row.review_status)) {
        return false;
      }
      if (rowFilter === "overridden" && !row.is_override) {
        return false;
      }
      if (
        q &&
        !`${row.slug} ${row.display_name} ${row.review_status} ${row.independence_group}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [mergedRows, rowFilter, search]);

  const getDraft = useCallback(
    (row: MergedSourceRow): DraftRow =>
      drafts[row.slug] ?? {
        review_status: row.review_status,
        license_terms: row.license_terms,
        independence_group: row.independence_group,
        editorial_note: row.editorial_note,
      },
    [drafts]
  );

  const updateDraft = (row: MergedSourceRow, patch: Partial<DraftRow>) => {
    setDrafts((prev) => ({
      ...prev,
      [row.slug]: { ...getDraft(row), ...patch },
    }));
  };

  const isRowDirty = (row: MergedSourceRow): boolean => {
    const d = drafts[row.slug];
    if (!d) return false;
    return (
      d.review_status !== row.review_status ||
      d.license_terms.trim() !== row.license_terms.trim() ||
      d.independence_group.trim() !== row.independence_group.trim() ||
      d.editorial_note.trim() !== row.editorial_note.trim()
    );
  };

  async function saveOverride(payload: {
    slug: string;
    review_status: SourceReviewStatus;
    display_name?: string;
    license_terms?: string;
    independence_group?: string;
    editorial_note?: string;
  }) {
    const normalizedSlug = normalizeSlugClient(payload.slug);
    if (!normalizedSlug || normalizedSlug === "unknown") {
      setFeedback({ kind: "err", text: "Enter a valid source name or slug." });
      return;
    }

    setSavingSlug(normalizedSlug);
    setFeedback(null);
    try {
      const overrideObj: SourceGovernanceOverride = {
        slug: normalizedSlug,
        review_status: payload.review_status,
        verified_at: new Date().toISOString(),
        ...(payload.display_name?.trim()
          ? { display_name: payload.display_name.trim() }
          : {}),
        ...(payload.license_terms?.trim()
          ? { license_terms: payload.license_terms.trim() }
          : {}),
        ...(payload.independence_group?.trim()
          ? { independence_group: payload.independence_group.trim() }
          : {}),
        ...(payload.editorial_note?.trim()
          ? { editorial_note: payload.editorial_note.trim() }
          : {}),
      };

      if (user) {
        await saveSourceGovernanceOverrideDoc(user.uid, overrideObj);
        setLocalOverrides((prev) => {
          const next = prev.filter((o) => normalizeSlugClient(o.slug) !== normalizedSlug);
          return [...next, overrideObj];
        });
      } else {
        const res = await fetch(
          `/api/signals/governance/${encodeURIComponent(normalizedSlug)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(overrideObj),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            (data as { error?: string }).error || "Failed to update source governance."
          );
        }
        if (Array.isArray((data as { overrides?: SourceGovernanceOverride[] }).overrides)) {
          setLocalOverrides((data as { overrides: SourceGovernanceOverride[] }).overrides);
        }
      }

      setDrafts((prev) => {
        const copy = { ...prev };
        delete copy[normalizedSlug];
        return copy;
      });
      setFeedback({
        kind: "ok",
        text: `Updated "${normalizedSlug}" → ${payload.review_status} (${getWeightLabel(
          payload.review_status
        )} evidence weight).`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Unable to save source status.",
      });
    } finally {
      setSavingSlug(null);
    }
  }

  async function resetOverride(slug: string) {
    const normalizedSlug = normalizeSlugClient(slug);
    setSavingSlug(normalizedSlug);
    setFeedback(null);
    try {
      if (user) {
        await deleteSourceGovernanceOverrideDoc(user.uid, normalizedSlug);
        setLocalOverrides((prev) =>
          prev.filter((o) => normalizeSlugClient(o.slug) !== normalizedSlug)
        );
      } else {
        const res = await fetch(
          `/api/signals/governance/${encodeURIComponent(normalizedSlug)}`,
          { method: "DELETE" }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            (data as { error?: string }).error || "Failed to reset source override."
          );
        }
        if (Array.isArray((data as { overrides?: SourceGovernanceOverride[] }).overrides)) {
          setLocalOverrides((data as { overrides: SourceGovernanceOverride[] }).overrides);
        }
      }

      setDrafts((prev) => {
        const copy = { ...prev };
        delete copy[normalizedSlug];
        return copy;
      });
      setFeedback({
        kind: "ok",
        text: `Reset "${normalizedSlug}" back to its built-in default governance status.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Unable to reset source status.",
      });
    } finally {
      setSavingSlug(null);
    }
  }

  async function handleAddSource(e: FormEvent) {
    e.preventDefault();
    const raw = newSlug.trim();
    if (!raw) {
      setFeedback({ kind: "err", text: "Provide a source name or slug to verify." });
      return;
    }
    setAddingSource(true);
    try {
      await saveOverride({
        slug: raw,
        display_name: raw,
        review_status: newStatus,
        license_terms: newLicense,
        editorial_note: newNote,
      });
      setNewSlug("");
      setNewLicense("");
      setNewNote("");
    } finally {
      setAddingSource(false);
    }
  }

  function handleExportVerifications() {
    const payload = buildSourceGovernanceBackup(localOverrides);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `oasios-source-verifications-${dateStamp}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setFeedback({
      kind: "ok",
      text:
        payload.override_count > 0
          ? `Exported ${payload.override_count} source verification override(s) to JSON.`
          : "Exported an empty source verification backup (0 custom overrides saved yet).",
    });
  }

  async function handleSelectImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFeedback(null);
    setPendingImport(null);
    try {
      const text = await file.text();
      const parsed = parseSourceGovernanceBackup(text);
      if (parsed.overrides.length === 0 && parsed.skipped.length === 0) {
        setFeedback({ kind: "err", text: "The selected JSON file contains 0 overrides." });
        return;
      }
      setImportMode("merge");
      setPendingImport({ fileName: file.name, parsed });
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not read backup file.",
      });
    }
  }

  const importPreviewCounts = useMemo(() => {
    if (!pendingImport) return null;
    const existingBySlug = new Map(
      localOverrides.map((o) => [normalizeSlugClient(o.slug), o]),
    );
    const incomingSlugs = new Set(pendingImport.parsed.overrides.map((o) => o.slug));
    let toAdd = 0;
    let toUpdate = 0;
    let unchanged = 0;
    for (const ov of pendingImport.parsed.overrides) {
      const prev = existingBySlug.get(ov.slug);
      if (!prev) toAdd += 1;
      else if (
        prev.review_status !== ov.review_status ||
        (prev.display_name ?? "") !== (ov.display_name ?? "") ||
        (prev.license_terms ?? "") !== (ov.license_terms ?? "") ||
        (prev.independence_group ?? "") !== (ov.independence_group ?? "") ||
        (prev.editorial_note ?? "") !== (ov.editorial_note ?? "")
      ) {
        toUpdate += 1;
      } else {
        unchanged += 1;
      }
    }
    const toRemove =
      importMode === "replace"
        ? [...existingBySlug.keys()].filter((slug) => !incomingSlugs.has(slug))
        : [];
    return { toAdd, toUpdate, unchanged, toRemove };
  }, [pendingImport, localOverrides, importMode]);

  async function applyPendingImport() {
    if (!pendingImport) return;
    setImporting(true);
    setFeedback(null);
    try {
      const incoming = pendingImport.parsed.overrides;
      const incomingSlugs = new Set(incoming.map((o) => o.slug));
      const existingSlugs = localOverrides.map((o) => normalizeSlugClient(o.slug));
      const toRemove =
        importMode === "replace"
          ? existingSlugs.filter((slug) => !incomingSlugs.has(slug))
          : [];

      let latestServerOverrides: SourceGovernanceOverride[] | null = null;
      const stamp = new Date().toISOString();

      for (const slug of toRemove) {
        if (user) {
          await deleteSourceGovernanceOverrideDoc(user.uid, slug);
        } else {
          const res = await fetch(`/api/signals/governance/${encodeURIComponent(slug)}`, {
            method: "DELETE",
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(
              (data as { error?: string }).error || `Failed to remove "${slug}".`,
            );
          }
          if (Array.isArray((data as { overrides?: SourceGovernanceOverride[] }).overrides)) {
            latestServerOverrides = (data as { overrides: SourceGovernanceOverride[] }).overrides;
          }
        }
      }

      const stampedIncoming = incoming.map((ov) => ({
        ...ov,
        verified_at: ov.verified_at || stamp,
      }));

      for (const ov of stampedIncoming) {
        if (user) {
          await saveSourceGovernanceOverrideDoc(user.uid, ov);
        } else {
          const res = await fetch(`/api/signals/governance/${encodeURIComponent(ov.slug)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(ov),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(
              (data as { error?: string }).error || `Failed to import "${ov.slug}".`,
            );
          }
          if (Array.isArray((data as { overrides?: SourceGovernanceOverride[] }).overrides)) {
            latestServerOverrides = (data as { overrides: SourceGovernanceOverride[] }).overrides;
          }
        }
      }

      if (user) {
        setLocalOverrides((prev) => {
          const kept =
            importMode === "replace"
              ? []
              : prev.filter((o) => !incomingSlugs.has(normalizeSlugClient(o.slug)));
          return [...kept, ...stampedIncoming].sort((a, b) => a.slug.localeCompare(b.slug));
        });
      } else if (latestServerOverrides) {
        setLocalOverrides(latestServerOverrides);
      }

      const skipNote =
        pendingImport.parsed.skipped.length > 0
          ? ` (${pendingImport.parsed.skipped.length} invalid row(s) skipped)`
          : "";
      const removeNote = toRemove.length > 0 ? `, removed ${toRemove.length}` : "";
      setFeedback({
        kind: "ok",
        text: `Imported ${stampedIncoming.length} source verification(s) (${importMode}${removeNote})${skipNote}.`,
      });
      setPendingImport(null);
      setDrafts({});
      await onRefresh();
    } catch (err) {
      setFeedback({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to import source verifications.",
      });
    } finally {
      setImporting(false);
    }
  }

  const exceedsCap = unverifiedStats.sharePct > 25;

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <button
        type="button"
        onClick={onToggleExpanded}
        className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-slate-50/70 transition-colors"
      >
        <div className="flex items-center gap-2.5">
          {exceedsCap ? (
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
          ) : (
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
          )}
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Source Verification &amp; Governance
            </div>
            <div className="font-mono text-[11px] tabular-nums text-slate-500">
              {mergedRows.length} sources · {unverifiedStats.overriddenCount} verified
              overrides ·{" "}
              <span className={exceedsCap ? "font-semibold text-amber-700" : "text-emerald-700"}>
                {unverifiedStats.sharePct}% unverified ({unverifiedStats.unverifiedCount}/
                {signals.length}) vs 25% cap
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs font-medium text-teal-800">
          <span>{expanded ? "Hide editor" : "Verify & edit sources"}</span>
          {expanded ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-slate-200 p-5 space-y-4">
          {exceedsCap && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="leading-relaxed">
                Unverified sources currently represent{" "}
                <span className="font-mono font-semibold tabular-nums">
                  {unverifiedStats.sharePct}%
                </span>{" "}
                of the corpus (exceeding the 25% diagnostic gate cap). Reclassify trusted
                sources below to a reviewed, community, or vendor tier — changes apply
                immediately to evidence weights, governance counts, and diagnostic gates.
              </div>
            </div>
          )}

          {!exceedsCap && signalAnalysis?.source_governance && (
            <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                Unverified source share is{" "}
                <span className="font-mono font-semibold tabular-nums">
                  {unverifiedStats.sharePct}%
                </span>{" "}
                (within the 25% diagnostic gate cap).
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-md border px-3 py-2 text-xs ${
                feedback.kind === "ok"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-800"
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Export / Import source verification overrides */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2.5 text-xs">
            <div className="text-slate-600">
              <strong className="text-[#102a43]">Verification backup:</strong>{" "}
              {unverifiedStats.overriddenCount} saved override(s). Export or import your source
              verifications as portable JSON.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportVerifications}
                className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:border-teal-600 hover:text-teal-800"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-[11px] font-semibold text-teal-900 hover:bg-teal-100 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                Import JSON
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void handleSelectImportFile(e)}
              />
            </div>
          </div>

          {pendingImport && importPreviewCounts && (
            <div className="space-y-2.5 rounded-md border border-teal-300 bg-teal-50/60 p-3 text-xs text-slate-800">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-[#102a43]">
                    Ready to import from <span className="font-mono">{pendingImport.fileName}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-700">
                    {pendingImport.parsed.overrides.length} valid override(s):{" "}
                    <strong>{importPreviewCounts.toAdd}</strong> new ·{" "}
                    <strong>{importPreviewCounts.toUpdate}</strong> updated ·{" "}
                    <strong>{importPreviewCounts.unchanged}</strong> unchanged
                    {importPreviewCounts.toRemove.length > 0 && (
                      <>
                        {" "}
                        · <strong className="text-rose-800">{importPreviewCounts.toRemove.length}</strong>{" "}
                        existing removed
                      </>
                    )}
                    .
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Import mode"
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as "merge" | "replace")}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                  >
                    <option value="merge">Merge (keep existing)</option>
                    <option value="replace">Replace all overrides</option>
                  </select>
                  <button
                    type="button"
                    disabled={importing || pendingImport.parsed.overrides.length === 0}
                    onClick={() => void applyPendingImport()}
                    className="rounded bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {importing ? "Importing…" : "Apply import"}
                  </button>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => setPendingImport(null)}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
              {pendingImport.parsed.skipped.length > 0 && (
                <div className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                  <strong>{pendingImport.parsed.skipped.length} entry(s) skipped:</strong>{" "}
                  {pendingImport.parsed.skipped
                    .slice(0, 3)
                    .map((s) => `#${s.index + 1}: ${s.reason}`)
                    .join(" · ")}
                  {pendingImport.parsed.skipped.length > 3 ? " …" : ""}
                </div>
              )}
            </div>
          )}

          {/* Add / Verify Custom Source */}
          <form
            onSubmit={handleAddSource}
            className="grid grid-cols-1 gap-2 rounded-md border border-slate-200 bg-slate-50/70 p-3 md:grid-cols-12"
          >
            <div className="md:col-span-3">
              <label className="mb-1 block text-[10px] font-semibold tracking-wide text-slate-600 uppercase">
                Source Slug / Name
              </label>
              <input
                type="text"
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                placeholder="e.g. semianalysis, epoch_ai"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="md:col-span-3">
              <label className="mb-1 block text-[10px] font-semibold tracking-wide text-slate-600 uppercase">
                Verification Status
              </label>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as SourceReviewStatus)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              >
                {STATUS_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label} ({opt.weight})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-[10px] font-semibold tracking-wide text-slate-600 uppercase">
                License / Terms
              </label>
              <input
                type="text"
                value={newLicense}
                onChange={(e) => setNewLicense(e.target.value)}
                placeholder="Optional license note"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-[10px] font-semibold tracking-wide text-slate-600 uppercase">
                Audit Note
              </label>
              <input
                type="text"
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Why verified"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="flex items-end md:col-span-2">
              <button
                type="submit"
                disabled={addingSource}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {addingSource ? "Saving..." : "Verify Source"}
              </button>
            </div>
          </form>

          {/* Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 text-xs">
              {(
                [
                  ["all", `All (${mergedRows.length})`],
                  [
                    "unverified",
                    `Unverified (${
                      mergedRows.filter((r) => UNVERIFIED_STATUSES.has(r.review_status))
                        .length
                    })`,
                  ],
                  ["overridden", `Overridden (${unverifiedStats.overriddenCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRowFilter(key)}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    rowFilter === key
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search sources..."
                className="w-48 rounded border border-slate-300 py-1 pr-2.5 pl-7 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Sources Table */}
          <div className="overflow-x-auto rounded-md border border-slate-200">
            <table className="w-full min-w-[720px] divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2 text-right">Signals</th>
                  <th className="px-3 py-2 text-right">Weight</th>
                  <th className="px-3 py-2">Verification Status</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {visibleRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-6 text-center text-xs text-slate-500"
                    >
                      No sources match the active filter.
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row) => {
                    const draft = getDraft(row);
                    const isUnverified = UNVERIFIED_STATUSES.has(draft.review_status);
                    const dirty = isRowDirty(row);
                    const busy = savingSlug === row.slug;
                    const metaOpen = expandedMetaSlug === row.slug;

                    return (
                      <tr key={row.slug} className="align-top hover:bg-slate-50/50">
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">
                              {row.display_name}
                            </span>
                            {row.is_override && (
                              <span className="font-mono text-[10px] font-semibold text-teal-800">
                                [OVERRIDE]
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                            {row.slug} · {row.independence_group}
                          </div>
                          {metaOpen ? (
                            <div className="mt-2 space-y-2 rounded border border-slate-200 bg-slate-50 p-2.5">
                              <div>
                                <label className="mb-0.5 block text-[10px] font-semibold text-slate-600 uppercase">
                                  License / Terms
                                </label>
                                <input
                                  type="text"
                                  value={draft.license_terms}
                                  onChange={(e) =>
                                    updateDraft(row, { license_terms: e.target.value })
                                  }
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                />
                              </div>
                              <div>
                                <label className="mb-0.5 block text-[10px] font-semibold text-slate-600 uppercase">
                                  Independence Group
                                </label>
                                <input
                                  type="text"
                                  value={draft.independence_group}
                                  onChange={(e) =>
                                    updateDraft(row, {
                                      independence_group: e.target.value,
                                    })
                                  }
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                                />
                              </div>
                              <div>
                                <label className="mb-0.5 block text-[10px] font-semibold text-slate-600 uppercase">
                                  Editorial / Verification Note
                                </label>
                                <input
                                  type="text"
                                  value={draft.editorial_note}
                                  onChange={(e) =>
                                    updateDraft(row, { editorial_note: e.target.value })
                                  }
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                />
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setExpandedMetaSlug(row.slug)}
                              className="mt-1 text-[11px] text-slate-500 underline-offset-2 hover:text-teal-800 hover:underline"
                            >
                              {row.license_terms}
                            </button>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          <div>{row.signal_count}</div>
                          <div className="text-[10px] text-slate-400">
                            {row.share_pct}%
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                          <span
                            className={
                              isUnverified ? "text-amber-700" : "text-emerald-700"
                            }
                          >
                            {getWeightLabel(draft.review_status)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <select
                            value={draft.review_status}
                            onChange={(e) =>
                              updateDraft(row, {
                                review_status: e.target.value as SourceReviewStatus,
                              })
                            }
                            aria-label={`Verification status for ${row.slug}`}
                            className={`w-full max-w-[260px] rounded border px-2 py-1 text-xs focus:border-teal-600 focus:outline-none ${
                              isUnverified
                                ? "border-amber-300 bg-amber-50/50 text-amber-900"
                                : "border-slate-300 bg-white text-slate-800"
                            }`}
                          >
                            {STATUS_GROUPS.map((group) => (
                              <optgroup key={group.label} label={group.label}>
                                {group.options.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                          {row.is_override && row.verified_at && (
                            <div className="mt-1 font-mono text-[10px] text-slate-400">
                              Verified {row.verified_at.slice(0, 10)} · default:{" "}
                              {row.base_status}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedMetaSlug(metaOpen ? null : row.slug)
                              }
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                            >
                              {metaOpen ? "Done" : "Notes"}
                            </button>
                            <button
                              type="button"
                              disabled={!dirty || busy}
                              onClick={() =>
                                void saveOverride({
                                  slug: row.slug,
                                  review_status: draft.review_status,
                                  display_name: row.display_name,
                                  license_terms: draft.license_terms,
                                  independence_group: draft.independence_group,
                                  editorial_note: draft.editorial_note,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                            >
                              <Save className="h-3 w-3" />
                              {busy ? "..." : "Save"}
                            </button>
                            {row.is_override && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void resetOverride(row.slug)}
                                title="Reset to built-in default"
                                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Reset
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
