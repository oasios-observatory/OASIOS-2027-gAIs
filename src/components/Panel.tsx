import { Activity, useState, type ReactNode } from "react";
export function Panel({ active, children }: { active: boolean; children: ReactNode }) {
  const [visited, visit] = useState(active);
  if (active && !visited) visit(true);
  return visited ? <Activity mode={active ? "visible" : "hidden"}>{children}</Activity> : null;
}
