import type { MethodMarkerShape } from "../utils/possibilityMap";

interface MarkerProps {
  shape: MethodMarkerShape;
  cx: number;
  cy: number;
  size: number;
  color: string;
  active?: boolean;
  strokeWidth?: number;
}

/**
 * Shape-encoded SVG marker for generation methods (never color alone).
 * Works cleanly in forced-colors mode via .obs-map-marker CSS rules.
 */
export function PossibilityMapMarker({
  shape,
  cx,
  cy,
  size,
  color,
  active = false,
  strokeWidth = 1.2,
}: MarkerProps) {
  const stroke = active ? "#102a43" : "#ffffff";
  const sw = active ? 2.1 : strokeWidth;

  if (shape === "square") {
    const s = size * 1.65;
    return (
      <rect
        className="obs-map-marker"
        x={cx - s / 2}
        y={cy - s / 2}
        width={s}
        height={s}
        fill={color}
        stroke={stroke}
        strokeWidth={sw}
      />
    );
  }
  if (shape === "triangle") {
    const h = size * 1.2;
    const w = size * 1.25;
    const pts = `${cx},${cy - h} ${cx + w},${cy + h * 0.82} ${cx - w},${cy + h * 0.82}`;
    return (
      <polygon
        className="obs-map-marker"
        points={pts}
        fill={color}
        stroke={stroke}
        strokeWidth={sw}
      />
    );
  }
  if (shape === "diamond") {
    const d = size * 1.3;
    const pts = `${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`;
    return (
      <polygon
        className="obs-map-marker"
        points={pts}
        fill={color}
        stroke={stroke}
        strokeWidth={sw}
      />
    );
  }
  if (shape === "cross") {
    const arm = size * 1.1;
    const t = Math.max(1.4, size * 0.48);
    const pts = [
      `${cx - t},${cy - arm}`,
      `${cx + t},${cy - arm}`,
      `${cx + t},${cy - t}`,
      `${cx + arm},${cy - t}`,
      `${cx + arm},${cy + t}`,
      `${cx + t},${cy + t}`,
      `${cx + t},${cy + arm}`,
      `${cx - t},${cy + arm}`,
      `${cx - t},${cy + t}`,
      `${cx - arm},${cy + t}`,
      `${cx - arm},${cy - t}`,
      `${cx - t},${cy - t}`,
    ].join(" ");
    return (
      <polygon
        className="obs-map-marker"
        points={pts}
        fill={color}
        stroke={stroke}
        strokeWidth={sw * 0.75}
      />
    );
  }
  return (
    <circle
      className="obs-map-marker"
      cx={cx}
      cy={cy}
      r={size}
      fill={color}
      stroke={stroke}
      strokeWidth={sw}
    />
  );
}
