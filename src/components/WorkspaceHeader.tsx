import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChartNoAxesCombined,
  ChevronRight,
  Cloud,
  Compass,
  FileText,
  FlaskConical,
  HardDrive,
  LayoutDashboard,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { destinations, routeHref, workspaceMenus } from "../utils/workflow";
import {
  runResearchSearch,
  type SearchResultKind,
} from "../utils/researchSearch";
import {
  loadLastWorkspaceViews,
  saveLastWorkspaceViews,
} from "../utils/researchWorkspace";
import {
  APP_REVISION_LABEL,
  APP_REVISION_TITLE,
} from "../constants/version";
import {
  applyDensityToDocument,
  loadDensityMode,
  saveDensityMode,
  type DensityMode,
} from "../utils/densityPreference";
import type { ExperimentSummary, ScenarioItem, SignalItem } from "../types";

const icons = [
  LayoutDashboard,
  Compass,
  ShieldCheck,
  FlaskConical,
  ChartNoAxesCombined,
  FileText,
];

const KIND_BADGE: Record<SearchResultKind, string> = {
  view: "bg-slate-100 text-slate-700 border-slate-200",
  experiment: "bg-teal-50 text-teal-800 border-teal-200",
  scenario: "bg-amber-50 text-amber-800 border-amber-200",
  signal: "bg-sky-50 text-sky-800 border-sky-200",
};

const FILTER_TABS: Array<{ id: SearchResultKind | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "view", label: `Views (${destinations.length})` },
  { id: "experiment", label: "Experiments" },
  { id: "scenario", label: "Scenarios" },
  { id: "signal", label: "Signals" },
];

function ResearchSearchDialog({
  experiments,
  scenarios,
  signals,
}: {
  experiments: ExperimentSummary[];
  scenarios: ScenarioItem[];
  signals: SignalItem[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [term, update] = useState("");
  const [kindFilter, setKindFilter] = useState<SearchResultKind | "all">("all");
  const [index, pick] = useState(0);

  const list = useMemo(
    () => runResearchSearch(term, { experiments, scenarios, signals }, kindFilter),
    [term, experiments, scenarios, signals, kindFilter],
  );

  function closeAndRestoreFocus() {
    ref.current?.close();
    requestAnimationFrame(() => triggerRef.current?.focus());
  }

  function show() {
    update("");
    setKindFilter("all");
    pick(0);
    ref.current?.showModal();
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        !e.altKey &&
        !e.shiftKey
      ) {
        e.preventDefault();
        show();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  const hasQuery = term.trim().length > 0;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Find a view or record"
        aria-keyshortcuts="Control+k Meta+k"
        onClick={show}
        className="flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-sm text-slate-100 hover:bg-white/10 cursor-pointer"
      >
        <Search size={16} />
        <span className="hidden xl:inline">Search</span>
        <kbd className="hidden text-xs text-slate-300 lg:inline">
          ⌘ / Ctrl K
        </kbd>
      </button>
      <dialog
        ref={ref}
        aria-label="Search views, experiments, scenarios and signals"
        className="m-auto w-[min(36rem,94vw)] rounded-2xl bg-white text-slate-900 shadow-2xl backdrop:bg-slate-950/50"
        onCancel={(e) => {
          e.preventDefault();
          closeAndRestoreFocus();
        }}
        onClick={(e) => {
          if (e.target === ref.current) closeAndRestoreFocus();
        }}
      >
        <div className="p-3">
          <div className="flex items-center gap-2.5 border-b border-slate-200 p-2">
            <Search size={18} className="text-slate-500 shrink-0" />
            <input
              ref={inputRef}
              aria-label="Search workspace views and records by title or ID"
              placeholder="Search views, experiments, scenarios, signals by title or ID…"
              role="combobox"
              aria-expanded="true"
              aria-controls="research-search-options"
              aria-activedescendant={
                list[index] ? "search-" + list[index].id : undefined
              }
              className="min-w-0 flex-1 rounded p-1.5 text-sm focus:outline-none"
              value={term}
              onChange={(e) => {
                update(e.target.value);
                pick(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  closeAndRestoreFocus();
                  return;
                }
                if (!list.length) return;
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const next =
                    (index + (e.key === "ArrowDown" ? 1 : -1) + list.length) %
                    list.length;
                  pick(next);
                  document
                    .getElementById("search-" + list[next].id)
                    ?.scrollIntoView({ block: "nearest" });
                }
                if (e.key === "Enter" && list[index]) {
                  e.preventDefault();
                  const target = list[index].href;
                  closeAndRestoreFocus();
                  location.hash = target;
                }
              }}
            />
            {hasQuery && (
              <button
                type="button"
                aria-label="Clear search query"
                onClick={() => {
                  update("");
                  pick(0);
                  inputRef.current?.focus();
                }}
                className="rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              aria-label="Close search"
              onClick={closeAndRestoreFocus}
              className="rounded p-1 hover:bg-slate-100 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 px-2 pt-2.5 pb-1">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setKindFilter(tab.id);
                  pick(0);
                  inputRef.current?.focus();
                }}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                  kindFilter === tab.id
                    ? "border-teal-700 bg-teal-700 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div
            role="listbox"
            id="research-search-options"
            aria-label="Search results"
            className="mt-1.5 max-h-[52vh] overflow-y-auto"
          >
            {list.map((item, i) => (
              <a
                key={item.id}
                id={"search-" + item.id}
                role="option"
                aria-selected={index === i}
                tabIndex={-1}
                href={item.href}
                onClick={() => closeAndRestoreFocus()}
                className={
                  "flex items-center justify-between gap-3 rounded-lg p-2.5 text-sm hover:bg-slate-100 " +
                  (index === i ? "bg-teal-50 text-teal-950" : "")
                }
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{item.title}</div>
                  <div className="truncate text-xs text-slate-500">{item.subtitle}</div>
                </div>
                <span
                  className={`shrink-0 rounded border px-2 py-0.5 text-[10.5px] font-medium ${KIND_BADGE[item.kind]}`}
                >
                  {item.kindLabel}
                </span>
              </a>
            ))}
          </div>

          {!list.length && (
            <div className="p-6 text-center text-sm text-slate-600">
              <p className="font-medium text-slate-800">
                No matches for {hasQuery ? `“${term.trim()}”` : "this filter"}.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Search checks titles and IDs across the active workspace. Private notes and source text stay excluded from search URLs and logs.
              </p>
            </div>
          )}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-2 pt-2 text-[11px] text-slate-500">
            <span>↑/↓ navigate · Enter open · Esc close</span>
            <span>Queries stay in memory (never written to URLs)</span>
          </div>
        </div>
      </dialog>
    </>
  );
}

export function WorkspaceHeader({
  view,
  cloud,
  syncing,
  docs,
  openGuide,
  scope = "preview",
  experiments = [],
  scenarios = [],
  signals = [],
}: {
  view: string;
  cloud: boolean;
  syncing: boolean;
  docs: string;
  openGuide: () => void;
  scope?: string;
  experiments?: ExperimentSummary[];
  scenarios?: ScenarioItem[];
  signals?: SignalItem[];
}) {
  const workspace =
    destinations.find((v) => v.key === view)?.workspace ?? "Overview";
  const [last, remember] = useState<Record<string, string>>(() =>
    loadLastWorkspaceViews(scope),
  );
  const [density, setDensity] = useState<DensityMode>(() =>
    loadDensityMode(scope),
  );
  const hash = location.hash;
  useEffect(() => {
    applyDensityToDocument(density);
    saveDensityMode(scope, density);
  }, [density, scope]);
  useEffect(() => {
    const nextHash = hash || routeHref("overview");
    remember((prev) => {
      if (prev[workspace] === nextHash) return prev;
      const updated = { ...prev, [workspace]: nextHash };
      saveLastWorkspaceViews(scope, updated);
      return updated;
    });
  }, [workspace, hash, scope]);

  return (
    <header className="no-print border-b border-slate-200 bg-white">
      <a
        href="#main-workspace"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main-workspace")?.focus();
        }}
        className="sr-only focus:not-sr-only"
      >
        Skip to workspace
      </a>
      <div className="bg-[#102a43] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 px-4 sm:px-6">
          <a
            href={routeHref("overview")}
            className="flex items-center gap-2.5 py-3"
            aria-label="OASIOS overview"
          >
            <img
              className="h-9 w-9 rounded-lg"
              src="/assets/aistudio/oasios-logo-720_79a70a2b.png"
              alt=""
            />
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-wider">
                OASIOS
                <span className="sr-only">
                  {" "}
                  ASI Ontologies &amp; Scenarios Observatory
                </span>
              </h1>
              <span
                title={APP_REVISION_TITLE}
                aria-label={APP_REVISION_TITLE}
                className="rounded border border-teal-300/40 bg-teal-500/20 px-1.5 py-0.5 font-mono text-xs font-semibold text-teal-100"
              >
                {APP_REVISION_LABEL}
              </span>
            </div>
          </a>
          <nav
            aria-label="Research workspaces"
            className="order-last grid w-full grid-cols-3 gap-x-1 sm:flex sm:justify-between lg:order-none lg:w-auto lg:flex-1 lg:justify-center"
          >
            {Object.keys(workspaceMenus).map((name, i) => {
              const Icon = icons[i];
              const current = name === workspace;
              return (
                <a
                  key={name}
                  href={
                    last[name] ||
                    routeHref(Object.keys(workspaceMenus[name])[0])
                  }
                  aria-current={current ? "true" : undefined}
                  className={
                    "flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap border-b-[3px] px-2 py-2.5 text-[13px] font-medium transition-colors lg:py-4 xl:px-3 " +
                    (current
                      ? "border-teal-300 bg-white/10 text-white"
                      : "border-transparent text-slate-200 hover:bg-white/10")
                  }
                >
                  <Icon size={15} className="hidden sm:block" />
                  {name}
                </a>
              );
            })}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <ResearchSearchDialog
              experiments={experiments}
              scenarios={scenarios}
              signals={signals}
            />
            <a
              href={routeHref("storage")}
              aria-label="Storage & Cloud"
              title="Database, sync and backups"
              className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20"
            >
              {cloud ? <Cloud size={16} /> : <HardDrive size={16} />}
              <span className="hidden sm:inline">
                {syncing ? "Syncing…" : cloud ? "Cloud sync" : "Storage"}
              </span>
            </a>
          </div>
        </div>
      </div>
      <div className="obs-subnav-bar border-b border-[#c7d4e1] bg-[#eef3f8]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-2 sm:px-6">
          <nav
            aria-label="Workflow views"
            className="flex min-w-0 items-center gap-1.5 overflow-x-auto"
          >
            {(() => {
              const wsIndex = Object.keys(workspaceMenus).indexOf(workspace);
              const WorkspaceIcon = icons[wsIndex >= 0 ? wsIndex : 0];
              return (
                <>
                  <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-1.5 py-1 text-[13px] font-semibold text-[#102a43]">
                    <WorkspaceIcon
                      size={14}
                      aria-hidden="true"
                      className="text-[#076d70]"
                    />
                    {workspace}
                    <ChevronRight
                      size={14}
                      aria-hidden="true"
                      className="text-[#64748b]"
                    />
                  </span>
                  <span
                    aria-hidden="true"
                    className="mr-1 h-5 w-px shrink-0 bg-[#b8c7d6]"
                  />
                </>
              );
            })()}
            {Object.entries(workspaceMenus[workspace]).map(([key, label]) => (
              <a
                key={key}
                href={routeHref(key)}
                aria-current={view === key ? "page" : undefined}
                className={
                  "obs-subnav-tab shrink-0 whitespace-nowrap rounded-md border px-3 py-1.5 text-[13px] transition-colors " +
                  (view === key
                    ? "border-[#9fb3c8] border-b-2 border-b-[#076d70] bg-white font-semibold text-[#0c2336] shadow-[0_1px_2px_rgba(16,42,67,0.08)]"
                    : "border-transparent font-medium text-[#334e68] hover:border-[#cbd5e1] hover:bg-white/80 hover:text-[#102a43]")
                }
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Interface density"
              className="inline-flex items-center rounded-md border border-[#9fb3c8] bg-[#dde6ef] p-0.5 text-xs"
            >
              {(["comfortable", "compact"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={density === mode}
                  onClick={() => setDensity(mode)}
                  className={
                    "rounded px-2.5 py-1 text-xs capitalize transition-colors cursor-pointer whitespace-nowrap shrink-0 " +
                    (density === mode
                      ? "bg-[#102a43] font-semibold text-white shadow-xs"
                      : "font-medium text-[#334e68] hover:bg-white/60 hover:text-[#102a43]")
                  }
                >
                  {mode}
                </button>
              ))}
            </div>
            {view !== "docs" && (
              <button
                type="button"
                className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent px-2.5 py-1.5 text-xs font-medium text-[#102a43] transition-colors hover:border-[#cbd5e1] hover:bg-white/80 cursor-pointer"
                onClick={openGuide}
                title={"Documentation for " + docs}
              >
                <BookOpen size={15} aria-hidden="true" className="text-[#076d70]" />
                View guide
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
