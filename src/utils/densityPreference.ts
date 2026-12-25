import { scopedStorageKey } from "./researchWorkspace.ts";

export type DensityMode = "comfortable" | "compact";

export const PDF_UNICODE_LIMITATION_NOTE =
  "Direct jsPDF exports use Latin-1 built-in fonts (Helvetica/Courier) and replace non-Latin-1 scripts (Cyrillic, Arabic, Chinese, Japanese) with spaces. For full multilingual or RTL exports, use your browser's Print → Save as PDF from the report preview.";

export function isDensityMode(value: unknown): value is DensityMode {
  return value === "comfortable" || value === "compact";
}

export function loadDensityMode(
  scope: string,
  storage?: Pick<Storage, "getItem">,
): DensityMode {
  const store =
    storage ??
    (typeof window !== "undefined" ? (() => {
      try {
        return window.localStorage;
      } catch {
        return undefined;
      }
    })() : undefined);
  if (!store) return "comfortable";
  try {
    const raw = store.getItem(scopedStorageKey(scope, "density"));
    return isDensityMode(raw) ? raw : "comfortable";
  } catch {
    return "comfortable";
  }
}

export function saveDensityMode(
  scope: string,
  mode: DensityMode,
  storage?: Pick<Storage, "setItem">,
): void {
  const store =
    storage ??
    (typeof window !== "undefined" ? (() => {
      try {
        return window.localStorage;
      } catch {
        return undefined;
      }
    })() : undefined);
  if (!store) return;
  try {
    store.setItem(scopedStorageKey(scope, "density"), mode);
  } catch {
    // Tolerate blocked storage or private-mode quota failures.
  }
}

export function applyDensityToDocument(mode: DensityMode): void {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.density = mode;
  }
}

/**
 * Formats a numeric research value while explicitly distinguishing missing/unavailable
 * observations from a measured zero.
 */
export function formatAccessibleValue(
  value: number | null | undefined,
  options: { decimals?: number; unit?: string } = {},
): { text: string; ariaLabel: string; isUnavailable: boolean } {
  const { decimals = 3, unit } = options;
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return {
      text: "—",
      ariaLabel: unit ? `Unavailable (${unit})` : "Unavailable",
      isUnavailable: true,
    };
  }
  const formatted = value.toFixed(decimals);
  return {
    text: unit ? `${formatted} ${unit}` : formatted,
    ariaLabel: unit ? `${formatted} ${unit}` : formatted,
    isUnavailable: false,
  };
}

/**
 * Detects characters outside ISO-8859-1 / Latin-1 that jsPDF built-in fonts cannot render directly.
 */
export function hasNonLatin1Chars(input: string): boolean {
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d) continue;
    if (code >= 0x20 && code <= 0x7e) continue;
    if (code >= 0xa0 && code <= 0xff) continue;
    return true;
  }
  return false;
}

/**
 * Relative luminance & WCAG 2.2 contrast ratio helpers (for automated design-token regression checks).
 */
export function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const lin = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = relativeLuminance(foregroundHex);
  const l2 = relativeLuminance(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}
