import { useEffect, useRef, useState } from "react";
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

const icons = [
  LayoutDashboard,
  Compass,
  ShieldCheck,
  FlaskConical,
  ChartNoAxesCombined,
  FileText,
];

function ViewFinder() {
  const ref = useRef<HTMLDialogElement>(null);
  const [term, update] = useState("");
  const [index, pick] = useState(0);
  const list = destinations.filter((d) =>
    [d.workspace, d.label, d.key]
      .join(" ")
      .toLowerCase()
      .includes(term.trim().toLowerCase()),
  );
  function show() {
    update("");
    pick(0);
    ref.current?.showModal();
    ref.current?.querySelector("input")?.focus();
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
  return (
    <>
      <button
        aria-label="Find a view"
        aria-keyshortcuts="Control+k Meta+k"
        onClick={show}
        className="flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-sm text-slate-100 hover:bg-white/10"
      >
        <Search size={16} />
        <span className="hidden xl:inline">Find a view</span>
        <kbd className="hidden text-xs text-slate-300 lg:inline">
          ⌘ / Ctrl K
        </kbd>
      </button>
      <dialog
        ref={ref}
        aria-label="Find a view"
        className="m-auto w-[min(32rem,94vw)] rounded-2xl bg-white text-slate-900 shadow-2xl backdrop:bg-slate-950/50"
        onClick={(e) => {
          if (e.target === ref.current) ref.current.close();
        }}
      >
        <div className="p-3">
          <div className="flex items-center gap-3 border-b border-slate-200 p-2">
            <Search size={18} />
            <input
              aria-label="Search workspace views"
              placeholder="Search workspace views…"
              role="combobox"
              aria-expanded="true"
              aria-controls="view-options"
              aria-activedescendant={
                list[index] ? "view-" + list[index].key : undefined
              }
              className="min-w-0 flex-1 rounded p-2 text-base"
              value={term}
              onChange={(e) => {
                update(e.target.value);
                pick(0);
              }}
              onKeyDown={(e) => {
                if (!list.length) return;
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const next =
                    (index + (e.key === "ArrowDown" ? 1 : -1) + list.length) %
                    list.length;
                  pick(next);
                  document
                    .getElementById("view-" + list[next].key)
                    ?.scrollIntoView({ block: "nearest" });
                }
                if (e.key === "Enter" && list[index]) {
                  ref.current?.close();
                  location.hash = routeHref(list[index].key);
                }
              }}
            />
            <button
              aria-label="Close view finder"
              onClick={() => ref.current?.close()}
            >
              <X size={20} />
            </button>
          </div>
          <div
            role="listbox"
            id="view-options"
            aria-label="Views"
            className="mt-2 max-h-[52vh] overflow-y-auto"
          >
            {list.map((v, i) => (
              <a
                key={v.key}
                id={"view-" + v.key}
                role="option"
                aria-selected={index === i}
                tabIndex={-1}
                href={routeHref(v.key)}
                onClick={() => ref.current?.close()}
                className={
                  "flex items-center justify-between gap-3 rounded-lg p-3 text-sm hover:bg-slate-100 " +
                  (index === i ? "bg-teal-50 text-teal-900" : "")
                }
              >
                {v.label}
                <span className="text-xs text-slate-500">{v.workspace}</span>
              </a>
            ))}
          </div>
          {!list.length && (
            <p className="p-5 text-sm text-slate-600">
              No views match this search.
            </p>
          )}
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
}: {
  view: string;
  cloud: boolean;
  syncing: boolean;
  docs: string;
  openGuide: () => void;
}) {
  const workspace =
    destinations.find((v) => v.key === view)?.workspace ?? "Overview";
  const [last, remember] = useState<Record<string, string>>({});
  const hash = location.hash;
  useEffect(() => {
    remember((prev) => ({
      ...prev,
      [workspace]: hash || routeHref("overview"),
    }));
  }, [workspace, hash]);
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
            <h1 className="text-lg font-bold tracking-wider">
              OASIOS
              <span className="sr-only">
                {" "}
                ASI Ontologies &amp; Scenarios Observatory
              </span>
            </h1>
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
                    "flex items-center justify-center gap-1.5 border-b-[3px] px-1 py-2.5 text-[13px] font-medium transition-colors lg:py-5 xl:px-3 " +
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
          <div className="ml-auto flex items-center gap-2">
            <ViewFinder />
            <a
              href={routeHref("storage")}
              aria-label="Storage & Cloud"
              title="Database, sync and backups"
              className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20"
            >
              {cloud ? <Cloud size={16} /> : <HardDrive size={16} />}
              <span className="hidden sm:inline">
                {syncing ? "Syncing…" : cloud ? "Cloud sync" : "Storage"}
              </span>
            </a>
          </div>
        </div>
      </div>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
        <nav
          aria-label="Workflow views"
          className="flex flex-wrap items-center gap-1"
        >
          <span className="mr-1 hidden items-center gap-1 text-xs text-slate-500 xl:flex">
            {workspace}
            <ChevronRight size={13} />
          </span>
          {Object.entries(workspaceMenus[workspace]).map(([key, label]) => (
            <a
              key={key}
              href={routeHref(key)}
              aria-current={view === key ? "page" : undefined}
              className={
                "rounded-md px-2.5 py-2 text-[13px] font-medium " +
                (view === key
                  ? "bg-teal-50 text-teal-900"
                  : "text-slate-600 hover:bg-slate-100")
              }
            >
              {label}
            </a>
          ))}
        </nav>
        {view !== "docs" && (
          <button
            className="flex items-center gap-2 rounded-md px-2 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
            onClick={openGuide}
            title={"Documentation for " + docs}
          >
            <BookOpen size={16} />
            View guide
          </button>
        )}
      </div>
    </header>
  );
}
