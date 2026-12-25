import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info, AlertTriangle } from "lucide-react";
import { formatAccessibleValue } from "../../utils/densityPreference";

export type ObsTone = "neutral" | "success" | "warning" | "danger" | "info";

const BADGE_CLASSES: Record<ObsTone, string> = {
  neutral: "bg-slate-100 text-slate-800 border-slate-300",
  success: "bg-emerald-50 text-emerald-900 border-emerald-300",
  warning: "bg-amber-50 text-amber-950 border-amber-300",
  danger: "bg-rose-50 text-rose-900 border-rose-300",
  info: "bg-sky-50 text-sky-900 border-sky-300",
};

const ALERT_CLASSES: Record<ObsTone, string> = {
  neutral: "bg-slate-50 text-slate-800 border-slate-300",
  success: "bg-emerald-50 text-emerald-950 border-emerald-300",
  warning: "bg-amber-50 text-amber-950 border-amber-300",
  danger: "bg-rose-50 text-rose-950 border-rose-300",
  info: "bg-sky-50 text-sky-950 border-sky-300",
};

const TONE_ICON = {
  neutral: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: AlertCircle,
  info: Info,
};

/**
 * Semantic status badge combining text + icon so meaning is never conveyed by color alone.
 */
export function ObsStatusBadge({
  tone = "neutral",
  children,
  showIcon = false,
  className = "",
}: {
  tone?: ObsTone;
  children: ReactNode;
  showIcon?: boolean;
  className?: string;
}) {
  const Icon = TONE_ICON[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium ${BADGE_CLASSES[tone]} ${className}`}
    >
      {showIcon && <Icon size={12} aria-hidden="true" className="shrink-0" />}
      {children}
    </span>
  );
}

/**
 * Accessible alert/status banner using role="alert" for errors/warnings and role="status" otherwise.
 */
export function ObsAlertBanner({
  tone = "info",
  title,
  children,
  action,
  className = "",
}: {
  tone?: ObsTone;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const Icon = TONE_ICON[tone];
  const role = tone === "danger" || tone === "warning" ? "alert" : "status";
  return (
    <div
      role={role}
      className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs ${ALERT_CLASSES[tone]} ${className}`}
    >
      <div className="flex items-start gap-2 min-w-0">
        <Icon size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
        <div className="min-w-0 space-y-0.5">
          {title && <p className="font-semibold">{title}</p>}
          <div>{children}</div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/**
 * Consistent empty state with explicit recovery action.
 */
export function ObsEmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-5 py-8 text-center">
      <p className="text-sm font-semibold text-[#102a43]">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-xs text-slate-600">{description}</p>
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}

/**
 * Keyboard-accessible labeled 2D scroll region (WCAG 1.4.10 Reflow / 2.1.1 Keyboard).
 */
export function ObsScrollRegion({
  label,
  children,
  className = "",
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className={`obs-scroll-region ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Renders numeric values while explicitly distinguishing unavailable/missing from 0.
 */
export function ObsDataValue({
  value,
  decimals = 3,
  unit,
  className = "",
}: {
  value: number | null | undefined;
  decimals?: number;
  unit?: string;
  className?: string;
}) {
  const { text, ariaLabel, isUnavailable } = formatAccessibleValue(value, { decimals, unit });
  return (
    <span
      aria-label={ariaLabel}
      className={`tabular-nums ${isUnavailable ? "text-slate-600" : ""} ${className}`}
      title={isUnavailable ? "Data unavailable (not zero)" : undefined}
    >
      {text}
    </span>
  );
}

/**
 * Standardized figure wrapper pairing visual charts with a concise interpretation
 * and an optional accessible data table alternative.
 */
export function ObsChartFrame({
  title,
  caption,
  children,
  table,
}: {
  title: string;
  caption: string;
  children: ReactNode;
  table?: ReactNode;
}) {
  return (
    <figure className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <figcaption className="text-sm font-semibold text-[#102a43]">{title}</figcaption>
        <p className="text-xs text-slate-600">{caption}</p>
      </div>
      {children}
      {table && (
        <details className="rounded-lg border border-slate-200 bg-slate-50/60 p-2.5 text-xs">
          <summary className="font-medium text-teal-900">View accessible data table</summary>
          <div className="mt-2">{table}</div>
        </details>
      )}
    </figure>
  );
}
