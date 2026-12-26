import { useId } from "react";
import {
  computeFingerprintGeometry,
  extractScenarioFingerprint,
  FINGERPRINT_ACTOR_CIRCLE_CAP,
  FINGERPRINT_HORIZON_MAX,
  FINGERPRINT_HORIZON_MIN,
  formatFingerprintValue,
  type ScenarioFingerprintInput,
} from "../utils/scenarioFingerprint";

interface Props {
  scenario: ScenarioFingerprintInput | null | undefined;
  size?: "compact" | "detail";
  showValues?: boolean;
  className?: string;
}

export function ScenarioFingerprintGlyph({
  scenario,
  size = "compact",
  showValues = false,
  className = "",
}: Props) {
  const titleId = useId();
  const descId = useId();
  const metrics = extractScenarioFingerprint(scenario);
  const geom = computeFingerprintGeometry(metrics);
  const width = size === "detail" ? 96 : 52;
  const height = size === "detail" ? 114 : 62;
  const barX = 8;
  const barY = 60;
  const barMaxW = 48;
  const barH = 5;

  const actorLabel = formatFingerprintValue(metrics.frontierActorCount, (n) =>
    metrics.actorCountCapped ? `${n}` : `${n}`,
  );
  const ringUnavailable =
    metrics.enforcementCapacity === null || metrics.alignmentRiskProxy === null;

  return (
    <div
      className={`inline-flex shrink-0 ${
        size === "detail" ? "flex-col items-start gap-3 sm:flex-row sm:items-center" : "items-center"
      } ${className}`}
    >
      <svg
        role="img"
        aria-labelledby={`${titleId} ${descId}`}
        width={width}
        height={height}
        viewBox="0 0 64 76"
        className="obs-fp-glyph shrink-0 text-[#102a43]"
      >
        <title id={titleId}>Scenario parameter fingerprint</title>
        <desc id={descId}>{metrics.textAlternative}</desc>

        {/* Surrounding ring: thickness = enforcement capacity, breaks = alignment risk proxy */}
        {metrics.alignmentRiskProxy === null && metrics.enforcementCapacity === null ? (
          <circle
            cx={geom.centerX}
            cy={geom.centerY}
            r={geom.ringRadius}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeDasharray="2 3"
            opacity={0.45}
          />
        ) : (
          <circle
            cx={geom.centerX}
            cy={geom.centerY}
            r={geom.ringRadius}
            fill="none"
            stroke={ringUnavailable ? "currentColor" : "#076d70"}
            strokeWidth={geom.ringStrokeWidth}
            strokeDasharray={
              metrics.alignmentRiskProxy === null ? "2 3" : geom.ringDashArray
            }
            strokeLinecap="butt"
            transform={`rotate(-90 ${geom.centerX} ${geom.centerY})`}
            opacity={metrics.enforcementCapacity === null ? 0.55 : 1}
          />
        )}

        {/* Inner circles: count = frontier actors (capped), radius = strategic decisiveness */}
        {metrics.drawnActorCircles === null ? (
          <text
            x={geom.centerX}
            y={geom.centerY + 3}
            textAnchor="middle"
            fontSize="8.5"
            fill="currentColor"
            fontFamily="var(--obs-font-mono)"
          >
            n/a
          </text>
        ) : (
          geom.circles.map((c, idx) => (
            <circle
              key={idx}
              cx={c.cx}
              cy={c.cy}
              r={c.r}
              fill={metrics.strategicDecisiveness === null ? "none" : "currentColor"}
              stroke="currentColor"
              strokeWidth={metrics.strategicDecisiveness === null ? 1.25 : 0.75}
              strokeDasharray={metrics.strategicDecisiveness === null ? "1.5 1.5" : undefined}
              fillOpacity={metrics.strategicDecisiveness === null ? 0 : 0.9}
            />
          ))
        )}

        {/* Numeric actor count readout (always printed, essential when capped > 8) */}
        <text
          x={56}
          y={11}
          textAnchor="end"
          fontSize="8"
          fontWeight="600"
          fill="currentColor"
          fontFamily="var(--obs-font-mono)"
        >
          {metrics.frontierActorCount === null
            ? "—"
            : metrics.actorCountCapped
              ? `${metrics.frontierActorCount}*`
              : actorLabel}
        </text>

        {/* Horizon bar below on fixed 1–50 yr scale */}
        <rect
          x={barX}
          y={barY}
          width={barMaxW}
          height={barH}
          rx={1.5}
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
          opacity={0.45}
        />
        {geom.horizonBarWidthFraction !== null ? (
          <rect
            x={barX}
            y={barY}
            width={Number((barMaxW * geom.horizonBarWidthFraction).toFixed(2))}
            height={barH}
            rx={1.5}
            fill="currentColor"
          />
        ) : (
          <line
            x1={barX + 2}
            y1={barY + barH / 2}
            x2={barX + barMaxW - 2}
            y2={barY + barH / 2}
            stroke="currentColor"
            strokeWidth="1"
            strokeDasharray="2 2"
            opacity={0.55}
          />
        )}
        <text
          x={barX + barMaxW / 2}
          y={73}
          textAnchor="middle"
          fontSize="7.2"
          fill="currentColor"
          fontFamily="var(--obs-font-mono)"
        >
          {metrics.horizonYears === null
            ? "unavail."
            : `${Number.isInteger(metrics.horizonYears) ? metrics.horizonYears : metrics.horizonYears.toFixed(1)}y`}
        </text>
      </svg>

      {showValues && (
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs text-slate-700 sm:grid-cols-2">
          <div>
            <dt className="font-medium text-slate-500">Frontier actors (circles, cap {FINGERPRINT_ACTOR_CIRCLE_CAP})</dt>
            <dd className="font-mono tabular-nums text-slate-900">
              {formatFingerprintValue(metrics.frontierActorCount, (n) =>
                metrics.actorCountCapped ? `${n} (${FINGERPRINT_ACTOR_CIRCLE_CAP} drawn)` : String(n),
              )}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-slate-500">Strategic decisiveness (circle size)</dt>
            <dd className="font-mono tabular-nums text-slate-900">
              {formatFingerprintValue(metrics.strategicDecisiveness, (n) => n.toFixed(2))}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-slate-500">Enforcement capacity (ring thickness)</dt>
            <dd className="font-mono tabular-nums text-slate-900">
              {formatFingerprintValue(metrics.enforcementCapacity, (n) => n.toFixed(2))}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-slate-500">Alignment risk proxy (1 − maturity, ring breaks)</dt>
            <dd className="font-mono tabular-nums text-slate-900">
              {formatFingerprintValue(metrics.alignmentRiskProxy, (n) =>
                `${n.toFixed(2)} (${geom.ringBreakCount} ${geom.ringBreakCount === 1 ? "break" : "breaks"})`,
              )}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="font-medium text-slate-500">
              Horizon (bar, fixed {FINGERPRINT_HORIZON_MIN}–{FINGERPRINT_HORIZON_MAX} yrs)
            </dt>
            <dd className="font-mono tabular-nums text-slate-900">
              {formatFingerprintValue(metrics.horizonYears, (n) =>
                `${Number.isInteger(n) ? n : n.toFixed(1)} yrs`,
              )}
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}

export function ScenarioFingerprintLegend({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`rounded border border-slate-200 bg-slate-50 text-slate-700 ${
        compact ? "px-2.5 py-2 text-[11px]" : "px-3 py-2.5 text-xs"
      }`}
    >
      <p className="font-semibold text-slate-900">
        Fingerprint key (stored inputs only; not derived outputs)
      </p>
      <p className="mt-0.5 leading-relaxed">
        <strong>Circles</strong> = frontier actors (max {FINGERPRINT_ACTOR_CIRCLE_CAP} drawn; exact count printed, * if capped) ·{" "}
        <strong>Circle size</strong> = strategic decisiveness (0–1) ·{" "}
        <strong>Ring thickness</strong> = enforcement capacity (0–1) ·{" "}
        <strong>Ring breaks</strong> = alignment risk proxy (1 − alignment maturity) ·{" "}
        <strong>Bar</strong> = horizon ({FINGERPRINT_HORIZON_MIN}–{FINGERPRINT_HORIZON_MAX} yrs). Dashed/“n/a” marks unavailable inputs.
      </p>
    </div>
  );
}
