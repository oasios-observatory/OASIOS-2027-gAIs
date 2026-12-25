# OASIOS visual system & accessibility (0.9.6)

Updated 2026-12-25. Applies across the **20 destinations** and **7 PDF report modes** while keeping the frozen `0.9.0` engine/schema/package metadata unchanged. The UI revision badge (`v0.9.6`) is centralized in `src/constants/version.ts` and displayed in `WorkspaceHeader.tsx`.

## Design tokens (`src/index.css`)

| Token | Value | Role / WCAG 2.2 AA check |
| --- | --- | --- |
| `--obs-navy` | `#102a43` | Primary header, brand, and headings |
| `--obs-teal-strong` | `#076d70` | Primary button fill (`6.12:1` contrast with `#ffffff`) |
| `--obs-teal` | `#087f83` | Brand accent text/links (`4.80:1` on `#ffffff`) |
| `--obs-teal-focus` | `#0d9488` | Focus ring on light surfaces (`3.74:1` on `#ffffff`, `3.51:1` on `#f5f8fb`) |
| `--obs-amber-focus` | `#d97706` | Focus ring on dark navy header (`4.60:1` on `#102a43`) |
| `--obs-paper` | `#f5f8fb` | Screen page backdrop |
| `--obs-surface` | `#ffffff` | Card and table surface |
| `--obs-border` | `#dce5ed` | Subtle card/divider border |
| `--obs-text-secondary` | `#334e68` | Secondary body text (`>= 8:1` on `#ffffff`) |
| `--obs-text-muted` | `#475569` | Metadata/labels (`>= 7:1` on `#ffffff`) |

> Avoid `slate-400` (`#94a3b8`, `2.56:1` on white) for text or essential UI indicators. Keep `ScenarioVisualizations.tsx` `indigo-*` vs. `teal-*` series colors distinct when comparing generation methods.

## Typography & multilingual fallbacks

- **UI (`--obs-font-ui`):** `Plus Jakarta Sans` (via Google Fonts CDN with offline/multilingual fallbacks: `Noto Sans`, `Noto Sans Arabic`, `Noto Sans CJK SC`, `Noto Sans CJK JP`, system UI stack).
- **Editorial (`--obs-font-editorial`):** `Source Serif 4`, `Noto Serif`, Georgia, Cambria, Times New Roman.
- **Technical / numeric (`--obs-font-mono`):** `JetBrains Mono`, `ui-monospace`, Menlo, Monaco, Consolas. All tables enable `font-variant-numeric: tabular-nums`.
- **Scalable roles (`rem`):** page `1.875rem` (clamp `28–30 px`), section `1.375rem`, panel `1.0625rem`, body `0.9375rem`, table `0.8125rem`, meta `0.75rem`.

## Density modes

The **Comfortable / Compact** toggle in `WorkspaceHeader` persists per account and storage mode (and tolerates blocked `localStorage`):

- `comfortable` (default): card pad `1.25rem`, table cells `0.625rem × 0.75rem`, control min-height `40 px`.
- `compact`: card pad `0.875rem`, table cells `0.375rem × 0.5rem`, control min-height `32 px` (stays above the WCAG 2.2 AA `24 × 24 CSS px` target minimum).
- Neither mode hides fields, truncates essential identifiers, or alters numeric precision.

## Shared accessible primitives (`src/components/ui/ObservatoryPrimitives.tsx`)

- **`ObsStatusBadge`**: color + text + optional icon (never color alone).
- **`ObsAlertBanner`**: `role="alert"` for errors/warnings, `role="status"` for informational states.
- **`ObsEmptyState`**: consistent empty state with explicit recovery action.
- **`ObsScrollRegion`**: keyboard-focusable labeled 2D scroll container (`role="region"`, `aria-label`, `tabIndex={0}`) for charts and wide tables.
- **`ObsDataValue`**: renders `—` with `aria-label="Unavailable"` for `null`/`undefined`/`NaN`, explicitly distinguishing missing values from `0`.
- **`ObsChartFrame`**: wraps figures with title, interpretation caption, and optional accessible `<details>` table.

## Interaction, motion & forced colors

- Visible 3 px `:focus-visible` outlines with `scroll-margin-top: 5rem` (WCAG 2.4.11 Focus Not Obscured).
- `@media (prefers-reduced-motion: reduce)` disables non-essential transitions and smooth scrolling.
- `@media (forced-colors: active)` enforces `CanvasText` borders and `Highlight` focus/active-tab indicators.
- In `TrajectoryComparison`, Series A uses solid line + circles and Series B uses dashed line + squares alongside distinct colors.

## PDF export & Unicode limitation

`src/utils/generateOasiosPdf.ts` uses `jsPDF` built-in Helvetica/Courier fonts (ISO-8859-1 / Latin-1) and transliterates common symbols (`→`, `≥`, `≤`, `Δ`, `ρ`, `−`, `×`, `•`, `·`), replacing remaining non-Latin-1 scripts (Cyrillic, Arabic/RTL, Chinese, Japanese) with spaces so the offline bundle stays lightweight without multi-megabyte embedded TTF fonts. `PdfReportTab.tsx` surfaces `PDF_UNICODE_LIMITATION_NOTE` next to the download/print buttons recommending **Print Dossier → Save as PDF** from the browser for full multilingual exports.

## Testing scope & limits

Automated unit tests verify token contrast ratios, density persistence/fallback, `ObsDataValue` unavailable-vs-zero semantics, revision metadata, and non-Latin-1 detection. Full WCAG 2.2 AA conformance **cannot** be claimed from automated tests alone: external Chromium screenshots (`1440/1024/768/390/320 px`, `200%`/`400%` zoom), `axe-core` scans, Windows forced-colors rendering, and manual NVDA/VoiceOver screen-reader passes were not available in this container and remain open verification steps.
