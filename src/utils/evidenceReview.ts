import { eventKey, type Doc } from "./discovery.ts";
import { PARAMETER_LABELS } from "./parameterLabels.ts";

export const stances = ["Supports", "Contradicts", "Ambiguous"] as const;
export type Review = {
  path: string;
  claim: string;
  stance: (typeof stances)[number];
  rationale: string;
  reviewer: string;
  recorded: string;
  withdrawn?: boolean;
};
export const reviewKey = "parameter_reviews_v1";

export function reviews(raw?: string): Review[] {
  if (!raw) return [];
  const list = JSON.parse(raw);
  if (
    !Array.isArray(list) ||
    !list.every(
      (r) =>
        r &&
        Object.hasOwn(PARAMETER_LABELS, r.path) &&
        stances.includes(r.stance) &&
        ["claim", "rationale", "reviewer", "recorded"].every(
          (k) => typeof r[k] === "string" && r[k].trim(),
        ) &&
        (r.withdrawn === undefined || typeof r.withdrawn === "boolean"),
    )
  ) {
    throw Error("Invalid review history");
  }
  return list;
}

export function claimKey(r: Pick<Review, "path" | "claim">) {
  return JSON.stringify([
    r.path,
    r.claim.normalize("NFC").trim().replace(/\s+/g, " "),
  ]);
}

export function reviewGroups(
  docs: Doc[],
  notes: Record<string, Record<string, string>>,
  links: Record<string, string>,
) {
  const groups = new Map<
    string,
    { doc: Doc; review: Review; event: string; sourceGroup?: string }[]
  >();
  const invalid: string[] = [];
  for (const doc of new Map(docs.map((d) => [d.id, d])).values()) {
    const note = notes[doc.id];
    if (!note?.[reviewKey]) continue;
    let history: Review[];
    try {
      history = reviews(note[reviewKey]);
    } catch {
      invalid.push(doc.id);
      continue;
    }
    const latest = new Map(history.map((r) => [claimKey(r), r]));
    for (const [key, review] of latest) {
      if (review.withdrawn) continue;
      const rows = groups.get(key) ?? [];
      rows.push({
        doc,
        review,
        event: links[doc.id] || eventKey(doc),
        sourceGroup: note["independent source group"]?.trim(),
      });
      groups.set(key, rows);
    }
  }
  return {
    invalid,
    rows: [...groups.entries()]
      .map(([key, items]) => {
        const counts = stances.map(
          (s) => items.filter((i) => i.review.stance === s).length,
        );
        return {
          key,
          items,
          counts,
          conflict: counts[0] > 0 && counts[1] > 0,
          events: new Set(items.map((i) => i.event)).size,
          sources: new Set(items.map((i) => i.sourceGroup).filter(Boolean))
            .size,
        };
      })
      .sort((a, b) => Number(b.conflict) - Number(a.conflict)),
  };
}
