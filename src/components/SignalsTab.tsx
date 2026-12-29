import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import type { User } from "firebase/auth";
import { TimeSeriesResearchPanel } from "./TimeSeriesResearchPanel.tsx";
import {
  DailySignalBriefPanel,
  type PostSyncBriefTrigger,
} from "./DailySignalBriefPanel.tsx";
import {
  BarChart3,
  Download,
  ExternalLink,
  Plus,
  Radio,
  RefreshCw,
  Rss,
  Search,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Upload,
} from "lucide-react";
import {
  deleteCustomFeedDoc,
  saveNewSignals,
  updateFeedCategoryDoc,
  updateFeedEnabledDoc,
  upsertSyncedFeeds,
} from "../services/firestoreOasios";
import type {
  AnalysisSuiteData,
  FeedCategory,
  FeedSourceItem,
  SignalItem,
  SignalTrend,
  SourceGovernanceOverride,
  TrendValidationSummary,
} from "../types";
import { STATUS_META_BY_VALUE } from "../constants/sourceGovernance";
import { SourceGovernancePanel } from "./SourceGovernancePanel";
import {
  ClusterSyndicationViewer,
  DirectionalPolarityChart,
  ResidualTriagePanel,
  SignalClassificationChart,
  SignalPhaseSpaceChart,
  SignalQuadrantScatter,
  SignalSourceTimelineChart,
  SignalTrendsChart,
  SourceIndependenceMatrixChart,
} from "./charts/SignalVisualizations";
import { enrichSignalsForPhaseSpace } from "../utils/signalPhaseSpaceCatalog.ts";
import { selectStaleFeeds, STALE_SYNC_OPTIONS } from "../utils/feedStaleness.ts";

const FEED_CATEGORY_ORDER: FeedCategory[] = [
  "Tech Company Blogs",
  "Research Labs",
  "Tech & AI News",
  "Academic & Preprints",
  "All Rights Reserved",
  "Custom Feeds",
];

const DEFAULT_MANUAL_SOURCE_SUGGESTIONS = [
  "arxiv",
  "github",
  "huggingface",
  "alignment_forum",
  "hackernews",
  "manual_feed",
];

function isSafeExternalUrl(url: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

interface CustomFeedBackupEntry {
  name: string;
  url: string;
  description?: string;
  category?: FeedCategory;
  enabled?: boolean;
}

function normalizeFeedUrl(raw: string): string {
  try {
    const parsed = new URL(raw.trim());
    parsed.hash = "";
    const normalizedPath = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${normalizedPath}${parsed.search}`;
  } catch {
    return raw.trim().toLowerCase().replace(/\/+$/, "");
  }
}

function parseCustomFeedsBackup(rawText: string): {
  entries: CustomFeedBackupEntry[];
  invalidCount: number;
} {
  const parsed = JSON.parse(rawText) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { feeds?: unknown }).feeds)
      ? ((parsed as { feeds: unknown[] }).feeds)
      : null;

  if (!list) {
    throw new Error(
      "Invalid backup file: expected an OASIOS feeds backup JSON object or an array of feeds."
    );
  }

  const entries: CustomFeedBackupEntry[] = [];
  let invalidCount = 0;

  for (const item of list) {
    if (!item || typeof item !== "object") {
      invalidCount += 1;
      continue;
    }
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const url = typeof rec.url === "string" ? rec.url.trim() : "";
    if (!name || !isSafeExternalUrl(url)) {
      invalidCount += 1;
      continue;
    }
    const description =
      typeof rec.description === "string" && rec.description.trim()
        ? rec.description.trim()
        : undefined;
    const category =
      typeof rec.category === "string" &&
      (FEED_CATEGORY_ORDER as string[]).includes(rec.category)
        ? (rec.category as FeedCategory)
        : undefined;
    const enabled = typeof rec.enabled === "boolean" ? rec.enabled : true;
    entries.push({ name, url, description, category, enabled });
  }

  return { entries, invalidCount };
}

function formatFeedSyncDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SignalsTab({
  user,
  signals,
  initialFeeds,
  trends,
  trendValidation,
  signalAnalysis,
  sourceGovernanceOverrides = [],
  onRefresh,
}: {
  user: User | null;
  signals: SignalItem[];
  initialFeeds?: FeedSourceItem[];
  trends: SignalTrend[];
  trendValidation: TrendValidationSummary | null;
  signalAnalysis?: AnalysisSuiteData["signal_analysis"] | null;
  sourceGovernanceOverrides?: SourceGovernanceOverride[];
  onRefresh: () => Promise<void>;
}) {
  const [filter, setFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [governanceFilter, setGovernanceFilter] = useState<
    "all" | "editorial_or_curated" | "preprints" | "exclude_unverified"
  >("all");
  const [governancePanelOpen, setGovernancePanelOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [vizTab, setVizTab] = useState<
    | "classifications"
    | "quadrant"
    | "phase-space"
    | "source-matrix"
    | "polarity"
    | "clusters"
    | "residual-triage"
    | "trends"
    | "sources"
    | "time-series"
  >("classifications");

  // Live feeds state
  const [feeds, setFeeds] = useState<FeedSourceItem[]>(initialFeeds ?? []);
  const [feedCategoryFilter, setFeedCategoryFilter] = useState<string>("all");
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingFeedId, setSyncingFeedId] = useState<string | null>(null);
  const [arxivQuery, setArxivQuery] = useState("");
  const [feedLimit, setFeedLimit] = useState("6");
  const [staleHours, setStaleHours] = useState<number>(24);
  const [syncingStale, setSyncingStale] = useState(false);
  const [feedMessage, setFeedMessage] = useState<string | null>(null);
  const [feedError, setFeedError] = useState<string | null>(null);

  // Add custom RSS/Atom feed state
  const [showAddFeed, setShowAddFeed] = useState(false);
  const [customFeedName, setCustomFeedName] = useState("");
  const [customFeedUrl, setCustomFeedUrl] = useState("");
  const [customFeedCategory, setCustomFeedCategory] =
    useState<FeedCategory>("Custom Feeds");
  const [addingFeed, setAddingFeed] = useState(false);
  const [importingFeeds, setImportingFeeds] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [postSyncTrigger, setPostSyncTrigger] =
    useState<PostSyncBriefTrigger | null>(null);
  const syncBriefNonceRef = useRef(0);

  const emitPostSyncBrief = useCallback(
    (ingestedCount: number, newSignals?: SignalItem[]) => {
      syncBriefNonceRef.current += 1;
      setPostSyncTrigger({
        nonce: syncBriefNonceRef.current,
        ingestedCount,
        signalIds: newSignals?.map((s) => s.id),
        newSignals,
      });
    },
    []
  );

  const customFeeds = useMemo(() => feeds.filter((f) => !f.builtin), [feeds]);
  const staleFeeds = useMemo(
    () => selectStaleFeeds(feeds, staleHours),
    [feeds, staleHours]
  );

  // Manual ingest state
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [sourceName, setSourceName] = useState("arxiv");
  const [sourceUrl, setSourceUrl] = useState("");
  const [ingesting, setIngesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialFeeds && initialFeeds.length > 0) {
      setFeeds(initialFeeds);
    }
  }, [initialFeeds]);

  const loadFeeds = useCallback(async () => {
    if (user && initialFeeds && initialFeeds.length > 0) {
      setFeeds(initialFeeds);
      return;
    }
    try {
      const res = await fetch("/api/signals/feeds");
      if (!res.ok) return;
      const json = (await res.json()) as { feeds?: FeedSourceItem[] };
      setFeeds(json.feeds ?? []);
    } catch {
      // Ignore transient network errors during poll
    }
  }, [user, initialFeeds]);

  useEffect(() => {
    void loadFeeds();
  }, [loadFeeds]);

  const distinctSources = useMemo(() => {
    const set = new Set(signals.map((s) => s.source_name));
    return [...set].sort();
  }, [signals]);

  const manualSourceSuggestions = useMemo(() => {
    const set = new Set<string>([
      ...DEFAULT_MANUAL_SOURCE_SUGGESTIONS,
      ...distinctSources,
    ]);
    return [...set].sort();
  }, [distinctSources]);

  const feedCategories = useMemo(
    () => FEED_CATEGORY_ORDER.filter((cat) => feeds.some((f) => f.category === cat)),
    [feeds]
  );

  const visibleFeeds = useMemo(() => {
    if (feedCategoryFilter === "all") return feeds;
    return feeds.filter((f) => f.category === feedCategoryFilter);
  }, [feeds, feedCategoryFilter]);

  const governanceStatusBySource = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of signalAnalysis?.source_governance?.sources ?? []) {
      map.set(entry.source_name.toLowerCase(), entry.review_status);
    }
    for (const ov of sourceGovernanceOverrides) {
      map.set(ov.slug.toLowerCase(), ov.review_status);
    }
    return map;
  }, [signalAnalysis, sourceGovernanceOverrides]);

  const phaseSpaceData = useMemo(
    () =>
      enrichSignalsForPhaseSpace({
        signals,
        signalAnalysis,
        sourceGovernanceOverrides,
      }),
    [signals, signalAnalysis, sourceGovernanceOverrides]
  );

  const getSourceGovernanceTier = useCallback(
    (src: string) => {
      const s = src.toLowerCase();
      const effectiveStatus = governanceStatusBySource.get(s);
      if (effectiveStatus) {
        const meta = STATUS_META_BY_VALUE.get(effectiveStatus);
        if (meta?.unverified) {
          return "unverified";
        }
        if (meta?.group === "preprint_technical_and_community") {
          return "preprint_or_community";
        }
        return "editorial_or_vendor";
      }
      if (
        s.includes("github") ||
        s.includes("hackernews") ||
        s === "hn" ||
        s === "custom"
      ) {
        return "unverified";
      }
      if (s.includes("arxiv") || s.includes("huggingface") || s.includes("alignment")) {
        return "preprint_or_community";
      }
      return "editorial_or_vendor";
    },
    [governanceStatusBySource]
  );

  const isCommercialRssFeed = (feed: FeedSourceItem) =>
    feed.category === "All Rights Reserved" ||
    (feed.kind === "rss_atom" &&
      (feed.category === "Tech & AI News" ||
        /mit|ars|wired|venturebeat|reuters|bloomberg|ft/i.test(feed.name)));

  const visibleSignals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return signals.filter((s) => {
      if (filter !== "all" && s.classification !== filter) return false;
      if (sourceFilter !== "all" && s.source_name !== sourceFilter) return false;
      const tier = getSourceGovernanceTier(s.source_name);
      if (governanceFilter === "editorial_or_curated" && tier !== "editorial_or_vendor") {
        return false;
      }
      if (governanceFilter === "preprints" && tier !== "preprint_or_community") {
        return false;
      }
      if (governanceFilter === "exclude_unverified" && tier === "unverified") {
        return false;
      }
      if (
        q &&
        !s.title.toLowerCase().includes(q) &&
        !s.content.toLowerCase().includes(q) &&
        !s.source_name.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [signals, filter, sourceFilter, governanceFilter, searchQuery, getSourceGovernanceTier]);

  async function handleSyncAll() {
    setSyncingAll(true);
    setFeedMessage(null);
    setFeedError(null);
    try {
      if (user) {
        const enabledFeeds = feeds.filter((f) => f.enabled);
        if (enabledFeeds.length === 0) {
          throw new Error("Enable at least one feed before syncing.");
        }
        const res = await fetch("/api/pipeline/sync-feeds", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            feeds: enabledFeeds,
            limit: Number(feedLimit) || 6,
            arxiv_query: arxivQuery.trim() || undefined,
          }),
        });
        const json = (await res.json()) as {
          error?: string;
          fetched_signals?: SignalItem[];
          updated_feeds?: FeedSourceItem[];
        };
        if (!res.ok) throw new Error(json.error || "Feed sync failed");

        const { ingested, duplicates } = await saveNewSignals(
          user.uid,
          json.fetched_signals ?? [],
          signals
        );
        const existingFeedIds = new Set(feeds.map((f) => f.id));
        await upsertSyncedFeeds(user.uid, json.updated_feeds ?? [], existingFeedIds);

        setFeedMessage(
          `Synced active feeds to workspace: ${ingested.length} new signals saved, ${duplicates} duplicates skipped.`
        );
        await onRefresh();
        emitPostSyncBrief(ingested.length, ingested);
        return;
      }

      const res = await fetch("/api/signals/feeds/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          limit: Number(feedLimit) || 6,
          arxiv_query: arxivQuery.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Feed sync failed");
      if (Array.isArray(json.feeds)) setFeeds(json.feeds);
      setFeedMessage(
        `Synced active feeds: ${json.total_ingested} new signals ingested, ${json.total_duplicates} duplicates skipped.`
      );
      await onRefresh();
      emitPostSyncBrief(Number(json.total_ingested ?? 0));
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : "Feed sync error");
    } finally {
      setSyncingAll(false);
    }
  }

  async function handleSyncStale() {
    setSyncingStale(true);
    setFeedMessage(null);
    setFeedError(null);
    try {
      const targetFeeds = selectStaleFeeds(feeds, staleHours);
      if (targetFeeds.length === 0) {
        setFeedMessage(
          `All active feeds were already synced within the last ${staleHours} hour${staleHours === 1 ? "" : "s"}.`
        );
        return;
      }
      if (user) {
        const res = await fetch("/api/pipeline/sync-feeds", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            feeds: targetFeeds,
            limit: Number(feedLimit) || 6,
            arxiv_query: arxivQuery.trim() || undefined,
          }),
        });
        const json = (await res.json()) as {
          error?: string;
          fetched_signals?: SignalItem[];
          updated_feeds?: FeedSourceItem[];
        };
        if (!res.ok) throw new Error(json.error || "Stale feed sync failed");

        const { ingested, duplicates } = await saveNewSignals(
          user.uid,
          json.fetched_signals ?? [],
          signals
        );
        const existingFeedIds = new Set(feeds.map((f) => f.id));
        await upsertSyncedFeeds(user.uid, json.updated_feeds ?? [], existingFeedIds);

        setFeedMessage(
          `Synced ${targetFeeds.length} stale feed${targetFeeds.length === 1 ? "" : "s"} (>${staleHours}h): ${ingested.length} new signals saved, ${duplicates} duplicates skipped.`
        );
        await onRefresh();
        emitPostSyncBrief(ingested.length, ingested);
        return;
      }

      const res = await fetch("/api/signals/feeds/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          older_than_hours: staleHours,
          limit: Number(feedLimit) || 6,
          arxiv_query: arxivQuery.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        feeds?: FeedSourceItem[];
        selected_count?: number;
        total_ingested?: number;
        total_duplicates?: number;
      };
      if (!res.ok) throw new Error(json.error || "Stale feed sync failed");
      if (Array.isArray(json.feeds)) setFeeds(json.feeds);
      const count = json.selected_count ?? targetFeeds.length;
      setFeedMessage(
        `Synced ${count} stale feed${count === 1 ? "" : "s"} (>${staleHours}h): ${json.total_ingested ?? 0} new signals ingested, ${json.total_duplicates ?? 0} duplicates skipped.`
      );
      await onRefresh();
      emitPostSyncBrief(Number(json.total_ingested ?? 0));
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : "Stale feed sync error");
    } finally {
      setSyncingStale(false);
    }
  }

  async function handleSyncSingle(feedId: string) {
    setSyncingFeedId(feedId);
    setFeedMessage(null);
    setFeedError(null);
    try {
      if (user) {
        const target = feeds.find((f) => f.id === feedId);
        if (!target) throw new Error("Feed not found.");
        const res = await fetch("/api/pipeline/sync-feeds", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            feeds: [target],
            limit: Number(feedLimit) || 6,
            arxiv_query: arxivQuery.trim() || undefined,
          }),
        });
        const json = (await res.json()) as {
          error?: string;
          results?: Array<{ name: string; status: string; error: string | null }>;
          fetched_signals?: SignalItem[];
          updated_feeds?: FeedSourceItem[];
        };
        if (!res.ok) throw new Error(json.error || "Feed sync failed");

        const { ingested, duplicates } = await saveNewSignals(
          user.uid,
          json.fetched_signals ?? [],
          signals
        );
        const existingFeedIds = new Set(feeds.map((f) => f.id));
        await upsertSyncedFeeds(user.uid, json.updated_feeds ?? [], existingFeedIds);

        const first = json.results?.[0];
        if (first?.status === "error") {
          setFeedError(first.error || "Feed sync failed");
        } else {
          setFeedMessage(
            `Synced '${first?.name ?? feedId}': ${ingested.length} saved to workspace, ${duplicates} duplicates.`
          );
        }
        await onRefresh();
        return;
      }

      const res = await fetch("/api/signals/feeds/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          feed_id: feedId,
          limit: Number(feedLimit) || 6,
          arxiv_query: arxivQuery.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (Array.isArray(json.feeds)) setFeeds(json.feeds);
      if (!res.ok) throw new Error(json.error || "Feed sync failed");
      const first = json.results?.[0];
      setFeedMessage(
        `Synced '${first?.name ?? feedId}': ${json.total_ingested} ingested, ${json.total_duplicates} duplicates.`
      );
      await onRefresh();
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : "Feed sync error");
    } finally {
      setSyncingFeedId(null);
    }
  }

  async function handleToggleFeed(feed: FeedSourceItem) {
    try {
      if (user) {
        const nextEnabled = !feed.enabled;
        await updateFeedEnabledDoc(user.uid, feed.id, nextEnabled);
        setFeeds((prev) =>
          prev.map((f) => (f.id === feed.id ? { ...f, enabled: nextEnabled } : f))
        );
        return;
      }

      const res = await fetch(`/api/signals/feeds/${feed.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !feed.enabled }),
      });
      if (!res.ok) return;
      const json = (await res.json()) as { feed: FeedSourceItem };
      setFeeds((prev) => prev.map((f) => (f.id === feed.id ? json.feed : f)));
    } catch {
      // Ignore toggle error
    }
  }

  async function handleChangeFeedCategory(
    feed: FeedSourceItem,
    nextCategory: FeedCategory
  ) {
    if (feed.category === nextCategory) return;
    setFeedError(null);
    setFeedMessage(null);
    try {
      if (user) {
        await updateFeedCategoryDoc(user.uid, feed.id, nextCategory);
        setFeeds((prev) =>
          prev.map((f) =>
            f.id === feed.id ? { ...f, category: nextCategory } : f
          )
        );
        setFeedMessage(`Moved '${feed.name}' to ${nextCategory}.`);
        return;
      }

      const res = await fetch(`/api/signals/feeds/${feed.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: nextCategory }),
      });
      const json = (await res.json()) as { error?: string; feed?: FeedSourceItem };
      if (!res.ok || !json.feed) {
        throw new Error(json.error || "Failed to move feed category.");
      }
      setFeeds((prev) => prev.map((f) => (f.id === feed.id ? json.feed! : f)));
      setFeedMessage(`Moved '${feed.name}' to ${nextCategory}.`);
    } catch (err) {
      setFeedError(
        err instanceof Error ? err.message : "Failed to update feed category."
      );
    }
  }

  async function handleAddCustomFeed(e: FormEvent) {
    e.preventDefault();
    if (!customFeedName.trim() || !customFeedUrl.trim()) return;
    setAddingFeed(true);
    setFeedMessage(null);
    setFeedError(null);
    try {
      if (user) {
        const res = await fetch("/api/pipeline/register-feed", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: customFeedName.trim(),
            url: customFeedUrl.trim(),
            category: customFeedCategory,
            sync_now: true,
            limit: Number(feedLimit) || 6,
          }),
        });
        const json = (await res.json()) as {
          error?: string;
          feed: FeedSourceItem;
          fetched_signals?: SignalItem[];
        };
        if (!res.ok) throw new Error(json.error || "Failed to add feed");

        const existingFeedIds = new Set(feeds.map((f) => f.id));
        await upsertSyncedFeeds(user.uid, [json.feed], existingFeedIds);
        const { ingested } = await saveNewSignals(
          user.uid,
          json.fetched_signals ?? [],
          signals
        );

        setCustomFeedName("");
        setCustomFeedUrl("");
        setCustomFeedCategory("Custom Feeds");
        setShowAddFeed(false);
        setFeedMessage(
          `Added & synced '${json.feed.name}' under ${json.feed.category}: ${ingested.length} new signals saved.`
        );
        await onRefresh();
        return;
      }

      const res = await fetch("/api/signals/feeds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: customFeedName.trim(),
          url: customFeedUrl.trim(),
          category: customFeedCategory,
          sync_now: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to add feed");
      setCustomFeedName("");
      setCustomFeedUrl("");
      setCustomFeedCategory("Custom Feeds");
      setShowAddFeed(false);
      setFeedMessage(
        `Added and synced '${json.feed.name}' under ${json.feed.category}: ${json.sync?.ingested ?? 0} signals ingested.`
      );
      await Promise.all([loadFeeds(), onRefresh()]);
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : "Failed to add custom feed");
    } finally {
      setAddingFeed(false);
    }
  }

  async function handleDeleteFeed(feed: FeedSourceItem) {
    setFeedError(null);
    setFeedMessage(null);
    try {
      if (user) {
        await deleteCustomFeedDoc(user.uid, feed.id);
        setFeeds((prev) => prev.filter((f) => f.id !== feed.id));
        setFeedMessage(`Removed feed '${feed.name}'.`);
        return;
      }

      const res = await fetch(`/api/signals/feeds/${feed.id}`, { method: "DELETE" });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || "Failed to delete feed.");
      }
      setFeeds((prev) => prev.filter((f) => f.id !== feed.id));
      setFeedMessage(`Removed feed '${feed.name}'.`);
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : "Failed to delete feed.");
    }
  }

  function handleExportAllFeeds() {
    setFeedError(null);
    if (feeds.length === 0) {
      setFeedError("No signal feeds to export yet.");
      return;
    }
    const payload = {
      format: "oasios-feeds-backup",
      version: 1,
      scope: "all",
      exported_at: new Date().toISOString(),
      feeds: feeds.map((f) => ({
        name: f.name,
        url: f.url,
        category: f.category,
        kind: f.kind,
        ...(f.source_slug ? { source_slug: f.source_slug } : {}),
        ...(f.description ? { description: f.description } : {}),
        enabled: f.enabled,
        builtin: Boolean(f.builtin),
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = `oasios-all-feeds-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objectUrl);
    setFeedMessage(
      `Exported all ${feeds.length} signal feed${feeds.length === 1 ? "" : "s"} (built-in and custom) to JSON backup.`
    );
  }

  function handleExportCustomFeeds() {
    setFeedError(null);
    if (customFeeds.length === 0) {
      setFeedError("No custom RSS/Atom feeds to export yet.");
      return;
    }
    const payload = {
      format: "oasios-custom-feeds-backup",
      version: 1,
      exported_at: new Date().toISOString(),
      feeds: customFeeds.map((f) => ({
        name: f.name,
        url: f.url,
        category: f.category,
        ...(f.description ? { description: f.description } : {}),
        enabled: f.enabled,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = `oasios-custom-feeds-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objectUrl);
    setFeedMessage(
      `Exported ${customFeeds.length} custom RSS/Atom feed${customFeeds.length === 1 ? "" : "s"} to JSON backup.`
    );
  }

  async function handleImportCustomFeeds(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setImportingFeeds(true);
    setFeedMessage(null);
    setFeedError(null);

    try {
      const text = await file.text();
      const { entries, invalidCount } = parseCustomFeedsBackup(text);
      if (entries.length === 0) {
        throw new Error(
          invalidCount > 0
            ? `No valid custom feed entries found (${invalidCount} invalid).`
            : "Backup file contains no custom feeds."
        );
      }

      const seenUrls = new Set(feeds.map((f) => normalizeFeedUrl(f.url)));
      let duplicates = 0;
      let failed = 0;
      const addedCloudFeeds: FeedSourceItem[] = [];
      let importedCount = 0;

      for (const entry of entries) {
        const key = normalizeFeedUrl(entry.url);
        if (seenUrls.has(key)) {
          duplicates += 1;
          continue;
        }
        seenUrls.add(key);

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
            const json = (await res.json()) as { error?: string; feed?: FeedSourceItem };
            if (!res.ok || !json.feed) {
              failed += 1;
              continue;
            }
            addedCloudFeeds.push({
              ...json.feed,
              enabled: entry.enabled !== false,
            });
            importedCount += 1;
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
            const json = (await res.json()) as { error?: string; feed?: FeedSourceItem };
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
            importedCount += 1;
          }
        } catch {
          failed += 1;
        }
      }

      if (user && addedCloudFeeds.length > 0) {
        const existingIds = new Set(feeds.map((f) => f.id));
        await upsertSyncedFeeds(user.uid, addedCloudFeeds, existingIds);
        setFeeds((prev) => {
          const existing = new Set(prev.map((f) => f.id));
          return [...prev, ...addedCloudFeeds.filter((f) => !existing.has(f.id))];
        });
      } else if (!user && importedCount > 0) {
        await loadFeeds();
      }

      const details = [
        `${duplicates} duplicate${duplicates === 1 ? "" : "s"} skipped`,
        invalidCount > 0 ? `${invalidCount} invalid` : null,
        failed > 0 ? `${failed} failed` : null,
      ]
        .filter(Boolean)
        .join(", ");

      setFeedMessage(
        `Imported ${importedCount} custom RSS/Atom feed${importedCount === 1 ? "" : "s"}${details ? ` (${details})` : ""}.`
      );
      if (importedCount > 0) {
        await onRefresh();
      }
    } catch (err) {
      setFeedError(
        err instanceof Error ? err.message : "Failed to import custom feeds backup."
      );
    } finally {
      setImportingFeeds(false);
    }
  }

  async function handleIngest(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setIngesting(true);
    setStatusMsg(null);
    try {
      if (user) {
        const res = await fetch("/api/pipeline/process-signal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim(),
            content: content.trim(),
            source_name: sourceName.trim() || "manual_feed",
            source_url: sourceUrl.trim() || null,
          }),
        });
        const json = (await res.json()) as { error?: string; signal: SignalItem };
        if (!res.ok) throw new Error(json.error || "Signal processing failed");

        const { ingested } = await saveNewSignals(user.uid, [json.signal], signals);
        setStatusMsg(
          ingested.length === 0
            ? "Duplicate signal detected via content hash; existing workspace record retained."
            : `Saved signal to workspace under '${json.signal.classification}' (relevance=${json.signal.relevance_score}).`
        );
        setTitle("");
        setContent("");
        setSourceUrl("");
        await onRefresh();
        return;
      }

      const res = await fetch("/api/signals/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          content: content.trim(),
          source_name: sourceName.trim() || "manual_feed",
          source_url: sourceUrl.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Ingest failed");
      setStatusMsg(
        json.duplicate
          ? "Duplicate signal detected via content hash; existing record retained."
          : `Ingested signal under '${json.signal.classification}' (relevance=${json.signal.relevance_score}).`
      );
      setTitle("");
      setContent("");
      setSourceUrl("");
      await onRefresh();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Ingest error");
    } finally {
      setIngesting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Live Real Feeds Panel */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Rss className="h-4 w-4 text-teal-700" />
              Live External Signal Feeds ({feeds.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Synchronizes live research preprints, alignment essays, frontier repositories, and RSS/Atom streams directly into the signal corpus.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportCustomFeeds}
              className="hidden"
              aria-label="Import RSS/Atom feeds JSON backup"
            />
            <button
              type="button"
              onClick={handleExportAllFeeds}
              disabled={feeds.length === 0}
              title={
                feeds.length === 0
                  ? "No feeds to export"
                  : `Export all ${feeds.length} feed(s) (built-in and custom) as JSON`
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Export All ({feeds.length})
            </button>
            <button
              type="button"
              onClick={handleExportCustomFeeds}
              disabled={customFeeds.length === 0}
              title={
                customFeeds.length === 0
                  ? "No custom feeds to export"
                  : `Export ${customFeeds.length} custom feed(s) as JSON`
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Export Custom ({customFeeds.length})
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              disabled={importingFeeds}
              title="Import OASIOS all-feeds or custom-feeds JSON backup"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              {importingFeeds ? "Importing..." : "Import Feeds"}
            </button>
            <button
              type="button"
              onClick={() => setShowAddFeed((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              {showAddFeed ? "Close Feed Form" : "Add RSS/Atom Feed"}
            </button>
            <div className="inline-flex items-center rounded-md border border-slate-300 bg-white overflow-hidden">
              <label htmlFor="oasios-stale-hours-select" className="sr-only">
                Stale feed threshold
              </label>
              <select
                id="oasios-stale-hours-select"
                value={staleHours}
                onChange={(e) => setStaleHours(Number(e.target.value))}
                title="Select how long since a feed was last synced"
                className="border-r border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 focus:outline-none"
              >
                {STALE_SYNC_OPTIONS.map((opt) => (
                  <option key={opt.hours} value={opt.hours}>
                    &gt; {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleSyncStale}
                disabled={syncingAll || syncingStale || staleFeeds.length === 0}
                title={
                  staleFeeds.length === 0
                    ? `All active feeds were synced within the last ${staleHours} hours`
                    : `Sync ${staleFeeds.length} active feed(s) never synced or older than ${staleHours} hours`
                }
                className="inline-flex items-center gap-1.5 bg-white px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingStale ? "animate-spin" : ""}`} />
                {syncingStale ? "Syncing..." : `Sync Stale (${staleFeeds.length})`}
              </button>
            </div>
            <button
              type="button"
              onClick={handleSyncAll}
              disabled={syncingAll || syncingStale}
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? "animate-spin" : ""}`} />
              {syncingAll ? "Syncing Feeds..." : "Sync All Active Feeds"}
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Optional arXiv Topic Filter (used when syncing arXiv)
            </label>
            <input
              type="text"
              value={arxivQuery}
              onChange={(e) => setArxivQuery(e.target.value)}
              placeholder="e.g., mechanistic interpretability OR compute governance (leave blank for cs.AI/cs.LG/cs.CY latest)"
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Items per Feed
            </label>
            <select
              value={feedLimit}
              onChange={(e) => setFeedLimit(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-xs"
            >
              <option value="4">4 items</option>
              <option value="6">6 items</option>
              <option value="10">10 items</option>
              <option value="15">15 items</option>
            </select>
          </div>
        </div>

        <p className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <span className="font-semibold text-slate-700">RSS/Atom access policy:</span>{" "}
          OASIOS indexes short excerpts only (title, summary up to 480 characters, date, and source link) — no full-text scraping or paywall bypass. Sync identifies itself as <span className="font-mono">OASIOS-Observatory</span>, checks <span className="font-mono">robots.txt</span> on RSS/Atom feeds, caps concurrency at 3 feeds, and spaces requests per host. Check publisher terms in Source Governance before adding or exporting feeds.
        </p>

        {showAddFeed && (
          <form
            onSubmit={handleAddCustomFeed}
            className="mt-4 grid grid-cols-1 gap-3 rounded-md border border-slate-200 bg-slate-50 p-4 md:grid-cols-12"
          >
            <p className="text-xs text-slate-600 md:col-span-12">
              Only add public RSS/Atom feeds you are permitted to read. Feeds disallowed by <span className="font-mono">robots.txt</span> will be skipped automatically.
            </p>
            <div className="md:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Feed Name
              </label>
              <input
                type="text"
                required
                value={customFeedName}
                onChange={(e) => setCustomFeedName(e.target.value)}
                placeholder="e.g., MIT Tech Review AI"
                className="w-full rounded border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>
            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Public RSS / Atom Feed URL
              </label>
              <input
                type="url"
                required
                value={customFeedUrl}
                onChange={(e) => setCustomFeedUrl(e.target.value)}
                placeholder="https://example.org/feed.xml"
                className="w-full rounded border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs"
              />
            </div>
            <div className="md:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Category
              </label>
              <select
                value={customFeedCategory}
                onChange={(e) => setCustomFeedCategory(e.target.value as FeedCategory)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                {FEED_CATEGORY_ORDER.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end md:col-span-2">
              <button
                type="submit"
                disabled={addingFeed}
                className="w-full rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {addingFeed ? "Adding..." : "Add & Sync"}
              </button>
            </div>
          </form>
        )}

        {feedMessage && (
          <div className="mt-3 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {feedMessage}
          </div>
        )}
        {feedError && (
          <div className="mt-3 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {feedError}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setFeedCategoryFilter("all")}
            className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition ${
              feedCategoryFilter === "all"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            All ({feeds.length})
          </button>
          {feedCategories.map((cat) => {
            const count = feeds.filter((f) => f.category === cat).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setFeedCategoryFilter(cat)}
                className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition ${
                  feedCategoryFilter === cat
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {cat} ({count})
              </button>
            );
          })}
        </div>

        <div className="mt-3 rounded border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
          <span className="font-semibold">Source Governance & Licensing Policy:</span>{" "}
          Commercial RSS/news streams (e.g., Tech &amp; AI News outlets) remain{" "}
          <span className="font-mono font-semibold">All Rights Reserved</span> — retain headline/summary metadata only without full-text republication. GitHub and HackerNews feeds are tagged unreviewed crowd artifacts and excluded by default from Evidence priors.
        </div>

        <div className="mt-3 max-h-[420px] overflow-auto rounded border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-medium">Active</th>
                <th className="px-3 py-2 font-medium">Feed Source</th>
                <th className="px-3 py-2 font-medium">Category &amp; Governance</th>
                <th className="px-3 py-2 font-medium">Last Sync</th>
                <th className="px-3 py-2 text-right font-medium">Fetched / New</th>
                <th className="px-3 py-2 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleFeeds.map((feed) => (
                <tr key={feed.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={feed.enabled}
                      onChange={() => void handleToggleFeed(feed)}
                      aria-label={`Toggle ${feed.name}`}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-slate-900">{feed.name}</div>
                    <div className="text-[11px] text-slate-500">{feed.description}</div>
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-slate-600 whitespace-nowrap">
                    <select
                      value={feed.category}
                      onChange={(e) =>
                        void handleChangeFeedCategory(
                          feed,
                          e.target.value as FeedCategory
                        )
                      }
                      aria-label={`Category for ${feed.name}`}
                      className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 hover:border-slate-300 focus:border-teal-600 focus:outline-none"
                    >
                      {FEED_CATEGORY_ORDER.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <div className="mt-0.5 font-mono text-[10px]">
                      {isCommercialRssFeed(feed) ? (
                        <span className="text-amber-700 font-semibold">
                          All Rights Reserved (metadata only)
                        </span>
                      ) : feed.kind === "github" || feed.kind === "hackernews" ? (
                        <span className="text-slate-500">unreviewed_crowd_artifact</span>
                      ) : feed.kind === "arxiv" || feed.kind === "huggingface" ? (
                        <span className="text-teal-800">open_preprint_index</span>
                      ) : (
                        <span className="text-emerald-700">curated_lab_or_forum</span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">
                    {feed.last_status === "idle" && (
                      <span className="text-slate-500">pending initial sync</span>
                    )}
                    {feed.last_status === "ok" && (
                      <div className="leading-tight">
                        <span className="text-emerald-700">ok</span>
                        {feed.last_synced_at && (
                          <div className="mt-0.5 text-[10px] tabular-nums text-slate-500 whitespace-nowrap">
                            {formatFeedSyncDateTime(feed.last_synced_at)}
                          </div>
                        )}
                      </div>
                    )}
                    {feed.last_status === "error" && (
                      <div className="leading-tight">
                        <span className="text-rose-700">
                          error: {feed.last_error ?? "sync failed"}
                        </span>
                        {feed.last_synced_at && (
                          <div className="mt-0.5 text-[10px] tabular-nums text-slate-500 whitespace-nowrap">
                            {formatFeedSyncDateTime(feed.last_synced_at)}
                          </div>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {feed.last_fetched_count} / {feed.last_ingested_count}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={syncingFeedId === feed.id || syncingAll}
                        onClick={() => void handleSyncSingle(feed.id)}
                        className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
                      >
                        {syncingFeedId === feed.id ? "Syncing..." : "Sync"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteFeed(feed)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title={feed.builtin ? "Delete preset feed" : "Delete custom feed"}
                        aria-label={`Delete ${feed.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Daily Signal Brief Module */}
      <DailySignalBriefPanel
        accountId={user?.uid ?? "preview"}
        signals={signals}
        isSignedIn={Boolean(user)}
        postSyncTrigger={postSyncTrigger}
      />

      {/* Manual Ingest Form */}
      <form
        onSubmit={handleIngest}
        className="rounded-lg border border-slate-200 bg-white p-5"
      >
        <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Plus className="h-4 w-4 text-teal-700" />
          Manual Weak Signal Entry
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Signal Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Recursive Interpretability Audits for Autonomous Agents"
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Source
            </label>
            <input
              type="text"
              required
              list="manual-signal-source-options"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              placeholder="e.g., arxiv, openai, custom_report"
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
            />
            <datalist id="manual-signal-source-options">
              {manualSourceSuggestions.map((src) => (
                <option key={src} value={src} />
              ))}
            </datalist>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Signal Abstract / Observation Content
            </label>
            <textarea
              rows={2}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Describe the technological, alignment, compute, governance, or geopolitical development..."
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Source URL (optional)
            </label>
            <input
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://arxiv.org/abs/..."
              className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between gap-4">
          <span className="text-xs text-slate-500">
            Runs extraction, normalization, SHA-256 deduplication, classification, and relevance scoring.
          </span>
          <button
            type="submit"
            disabled={ingesting}
            className="rounded-md bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {ingesting ? "Processing..." : "Process & Persist Signal"}
          </button>
        </div>
        {statusMsg && (
          <div className="mt-3 rounded border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-900">
            {statusMsg}
          </div>
        )}
      </form>

      {/* Signal Analytics & Visualizations */}
      {signalAnalysis && (
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <BarChart3 className="h-4 w-4 text-teal-700" />
                Signal Intelligence Visualizations
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Inspect corpus classification quality, relevance × confidence quadrant, validated trend convergence, and source velocity.
              </p>
            </div>
            <div className="flex flex-wrap gap-1 rounded-md bg-slate-100 p-1">
              {(
                [
                  ["classifications", "Classification Quality"],
                  ["quadrant", "Relevance × Confidence"],
                  ["phase-space", "Signal Phase Space"],
                  ["source-matrix", "Source Matrix"],
                  ["polarity", "Directional Polarity"],
                  ["clusters", "Event Clusters"],
                  ["residual-triage", "Residual Triage"],
                  ["trends", "Validated Trends"],
                  ["sources", "Sources & Timeline"],
                  ["time-series", "Time-Series Research"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setVizTab(key)}
                  className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    vizTab === key
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {(signalAnalysis.classifier_benchmark || signalAnalysis.source_governance) && (
            <div className="mb-4 grid grid-cols-1 gap-3 border-b border-slate-100 pb-4 text-[11px] md:grid-cols-2">
              {signalAnalysis.classifier_benchmark && (
                <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 font-mono tabular-nums text-slate-700">
                  <span className="font-sans font-semibold text-slate-900">
                    External Eval ({signalAnalysis.classifier_benchmark.benchmark_name}, n={signalAnalysis.classifier_benchmark.total_cases}):{" "}
                  </span>
                  {signalAnalysis.classifier_benchmark.macro_f1_pct}% macro F1 ·{" "}
                  {signalAnalysis.classifier_benchmark.micro_f1_pct ?? signalAnalysis.classifier_benchmark.macro_f1_pct}% micro F1 ·{" "}
                  {signalAnalysis.classifier_benchmark.ai_context_gate
                    ? `${signalAnalysis.classifier_benchmark.ai_context_gate.false_negative_rate_pct}% gate FNR`
                    : `${signalAnalysis.classifier_benchmark.primary_accuracy_pct ?? signalAnalysis.classifier_benchmark.overall_accuracy_pct}% acc`}
                </div>
              )}
              {signalAnalysis.source_governance && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-2 font-mono tabular-nums text-slate-700">
                  <div>
                    <span className="font-sans font-semibold text-slate-900">
                      Source Governance:{" "}
                    </span>
                    {signalAnalysis.source_governance.independence_group_count} groups ·{" "}
                    {signalAnalysis.source_governance.reviewed_or_editorial_signals} editorial ·{" "}
                    {signalAnalysis.source_governance.preprint_or_community_signals} preprint ·{" "}
                    {signalAnalysis.source_governance.unverified_or_crowd_signals} crowd
                  </div>
                  <button
                    type="button"
                    onClick={() => setGovernancePanelOpen(true)}
                    className="font-sans text-[11px] font-medium text-teal-800 hover:underline"
                  >
                    Verify sources
                  </button>
                </div>
              )}
            </div>
          )}

          {vizTab === "classifications" && (
            <SignalClassificationChart
              classifications={signalAnalysis.classifications}
            />
          )}
          {vizTab === "quadrant" && (
            <SignalQuadrantScatter points={signalAnalysis.scatter_points} />
          )}
          {vizTab === "phase-space" && (
            <SignalPhaseSpaceChart data={phaseSpaceData} />
          )}
          {vizTab === "source-matrix" && (
            <SourceIndependenceMatrixChart data={phaseSpaceData} />
          )}
          {vizTab === "polarity" && (
            <DirectionalPolarityChart data={phaseSpaceData} />
          )}
          {vizTab === "clusters" && (
            <ClusterSyndicationViewer
              data={phaseSpaceData}
              clusteringSummary={signalAnalysis.event_clustering}
            />
          )}
          {vizTab === "residual-triage" && (
            <ResidualTriagePanel data={phaseSpaceData} />
          )}
          {vizTab === "trends" && (
            <div className="space-y-2">
              {trendValidation?.is_overlapping && trendValidation.total_mention_share_pct && (
                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                  Note: Multi-label theme shares overlap and sum to {trendValidation.total_mention_share_pct}% (&gt;100%).
                </div>
              )}
              <SignalTrendsChart trends={trends} />
            </div>
          )}
          {vizTab === "sources" && (
            <SignalSourceTimelineChart
              sources={signalAnalysis.source_breakdown}
              timeline={signalAnalysis.timeline}
            />
          )}
          {vizTab === "time-series" && <TimeSeriesResearchPanel />}
        </div>
      )}

      {/* Source Verification & Governance Tool */}
      <SourceGovernancePanel
        user={user}
        signals={signals}
        feeds={feeds}
        overrides={sourceGovernanceOverrides}
        signalAnalysis={signalAnalysis}
        onRefresh={onRefresh}
        expanded={governancePanelOpen}
        onToggleExpanded={() => setGovernancePanelOpen((prev) => !prev)}
      />

      {/* Signal Corpus & Trends */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Radio className="h-4 w-4 text-teal-700" />
                Signal Corpus ({visibleSignals.length} of {signals.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter signals..."
                    className="w-40 rounded border border-slate-300 py-1 pr-2.5 pl-7 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <select
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value)}
                  className="rounded border border-slate-300 px-2.5 py-1 text-xs"
                >
                  <option value="all">All sources</option>
                  {distinctSources.map((src) => (
                    <option key={src} value={src}>
                      {src}
                    </option>
                  ))}
                </select>
                <select
                  value={governanceFilter}
                  onChange={(e) =>
                    setGovernanceFilter(
                      e.target.value as
                        | "all"
                        | "editorial_or_curated"
                        | "preprints"
                        | "exclude_unverified"
                    )
                  }
                  className="rounded border border-slate-300 px-2.5 py-1 text-xs"
                >
                  <option value="all">All governance tiers</option>
                  <option value="exclude_unverified">Exclude unverified (GitHub/HN)</option>
                  <option value="editorial_or_curated">Editorial &amp; research labs</option>
                  <option value="preprints">Preprints &amp; community</option>
                </select>
                <select
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  className="rounded border border-slate-300 px-2.5 py-1 text-xs"
                >
                  <option value="all">All classifications</option>
                  <option value="alignment_and_safety">alignment_and_safety</option>
                  <option value="compute_and_hardware">compute_and_hardware</option>
                  <option value="governance_and_policy">governance_and_policy</option>
                  <option value="geopolitics_and_security">geopolitics_and_security</option>
                  <option value="economic_and_labor">economic_and_labor</option>
                  <option value="ai_capability">ai_capability</option>
                  <option value="general_weak_signal">general_weak_signal</option>
                </select>
              </div>
            </div>

            <div className="space-y-3">
              {visibleSignals.length === 0 ? (
                <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  No signals match the active search or filters.
                </div>
              ) : (
                visibleSignals.map((sig) => (
                  <div
                    key={sig.id}
                    className="rounded-md border border-slate-200 p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="text-sm font-semibold text-slate-900">
                        {isSafeExternalUrl(sig.source_url) ? (
                          <a
                            href={sig.source_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-slate-900 hover:text-teal-800 hover:underline"
                          >
                            <span>{sig.title}</span>
                            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          </a>
                        ) : (
                          sig.title
                        )}
                      </div>
                      <span className="font-mono text-[11px] font-semibold tabular-nums text-teal-800">
                        rel={sig.relevance_score.toFixed(3)}
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-slate-600">
                      {sig.content}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500">
                      <span>{sig.classification}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">conf={sig.confidence_score}</span>
                      <span aria-hidden="true">·</span>
                      <span>source={sig.source_name}</span>
                      {sig.publication_date && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{sig.publication_date}</span>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-4">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <TrendingUp className="h-4 w-4 text-teal-700" />
                Detected Thematic Trends
              </h2>
              <p className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span>
                  Validated against AI / AGI / ASI concept ontology
                  {trendValidation && (
                    <span className="font-mono tabular-nums">
                      {" "}
                      ({trendValidation.validated_count} passed ·{" "}
                      {trendValidation.filtered_noise_terms_count} non-domain terms
                      filtered)
                    </span>
                  )}
                </span>
              </p>
            </div>

            <div className="space-y-2.5">
              {trends.length === 0 ? (
                <div className="text-xs text-slate-500">
                  Ingest additional AI/AGI/ASI signals to validate recurring thematic concepts.
                </div>
              ) : (
                trends.map((t) => (
                  <div
                    key={t.concept_id ?? t.topic}
                    className="rounded border border-slate-200 px-3 py-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900">{t.topic}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                          {t.domain_dimension ?? t.classifications[0] ?? "ai_capability"}
                          {typeof t.source_count === "number" && (
                            <>
                              {" · "}
                              <span className="tabular-nums">
                                {t.source_count}{" "}
                                {t.source_count === 1 ? "source" : "sources"}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
                        <div className="font-semibold text-teal-800">
                          {t.signal_count} signals
                        </div>
                        <div className="text-slate-500">
                          val={typeof t.validation_score === "number" ? t.validation_score.toFixed(2) : "—"}
                          {" · "}rel={t.mean_relevance.toFixed(2)}
                        </div>
                      </div>
                    </div>
                    {t.matched_aliases && t.matched_aliases.length > 0 && (
                      <div className="mt-1.5 border-t border-slate-100 pt-1 text-[11px] text-slate-500">
                        Matched terms:{" "}
                        <span className="font-mono text-slate-600">
                          {t.matched_aliases.join(", ")}
                        </span>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {trendValidation &&
              (trendValidation.rejected_noise_sample.length > 0 ||
                trendValidation.rejected_concepts.length > 0) && (
                <div className="mt-4 border-t border-slate-200 pt-3 text-[11px] text-slate-500">
                  <div className="font-medium text-slate-700">
                    ThematicTrendValidator Audit
                  </div>
                  {trendValidation.rejected_noise_sample.length > 0 && (
                    <div className="mt-1">
                      Filtered generic / non-AI tokens:{" "}
                      <span className="font-mono text-slate-600">
                        {trendValidation.rejected_noise_sample.join(", ")}
                      </span>
                    </div>
                  )}
                  {trendValidation.rejected_concepts.length > 0 && (
                    <div className="mt-1.5 space-y-0.5">
                      {trendValidation.rejected_concepts.slice(0, 3).map((rc) => (
                        <div key={rc.topic} className="text-slate-500">
                          Excluded <span className="font-medium text-slate-700">{rc.topic}</span>:{" "}
                          {rc.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
          </div>
        </div>
      </div>
    </div>
  );
}
