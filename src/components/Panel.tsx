import { Activity, Suspense, useState, type ReactNode } from "react";

function PanelFallback() {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-5 py-10 text-center text-xs text-slate-500">
      Loading module…
    </div>
  );
}

export function Panel({ active, children }: { active: boolean; children: ReactNode }) {
  const [visited, visit] = useState(active);
  if (active && !visited) visit(true);
  return visited ? (
    <Activity mode={active ? "visible" : "hidden"}>
      <Suspense fallback={<PanelFallback />}>{children}</Suspense>
    </Activity>
  ) : null;
}
