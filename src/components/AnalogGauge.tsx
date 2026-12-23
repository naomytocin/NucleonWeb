import type { JSX } from 'react';

/**
 * AnalogGauge — clean minimalist analog gauge for the RBMK-1000 control room.
 *
 * viewBox="0 0 200 175" with the SVG dial only (arc, ticks, needle, hub).
 * Label and digital readout are HTML elements above/below the SVG to avoid
 * text-dial overlap.
 *
 * Arc spans -120° to +120° (top-centered, min at bottom-left, max at bottom-right).
 * Only 3 tick labels: Min at -120°, Mid at 0°, Max at +120°, placed OUTSIDE arc radius (r=72).
 * Thin needle: native SVG <line> rotated with transform="rotate(<angle> 100 87.5)" locked to center pivot.
 * Center hub cap: small circle at center.
 * Digital readout: tabular-nums text-sm font-semibold, below the SVG dial.
 * value displayed cleanly: Math.round() or .toFixed(1)/.toFixed(2) — NEVER raw floating-point.
 * dangerZone: needle turns red-500 while value inside it.
 * Responsive w-full h-full.
 */
export interface AnalogGaugeProps {
  /** Text label rendered above the dial (HTML). */
  label: string;
  /** Current reading (used for needle position). */
  value: number;
  /** Scale minimum. */
  min: number;
  /** Scale maximum. */
  max: number;
  /** Unit suffix appended to the digital readout (e.g. "°C", "kW", "%"). */
  unit: string;
  /** @deprecated Fixed at 3 tick labels (Min, Mid, Max). Kept for compatibility. */
  tickCount?: number;
  /** Optional danger band in value units; needle turns red-500 while value is inside it. */
  dangerZone?: { min: number; max: number };
  /** Optional formatted readout text for the digital display. If not provided, value is formatted automatically. */
  readout?: string;
}

export type DangerZone = AnalogGaugeProps['dangerZone'];

const VIEWBOX_WIDTH = 200;
const VIEWBOX_HEIGHT = 175;
const CENTER_X = VIEWBOX_WIDTH / 2; // 100
const CENTER_Y = 87.5; // pivot point, leaving room below for readout
const ARC_RADIUS = 70; // main arc radius
const LABEL_RADIUS = 72; // tick labels placed OUTSIDE arc radius
const NEEDLE_LENGTH = 58; // needle reaches near arc
const START_ANGLE_DEG = -120; // min at bottom-left
const END_ANGLE_DEG = 120; // max at bottom-right
const SWEEP_DEG = END_ANGLE_DEG - START_ANGLE_DEG; // 240°

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e4) / 1e4;
}

function fmt(n: number): string {
  return String(round4(n));
}

/** Point at `angleDeg` (0° = up, clockwise-positive) on radius `radius`. */
function pointAt(angleDeg: number, radius: number, cx: number = CENTER_X, cy: number = CENTER_Y): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + radius * Math.sin(rad), y: cy - radius * Math.cos(rad) };
}

/** Map a value to needle angle in degrees; value is clamped to [min, max]. */
function valueToAngle(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return START_ANGLE_DEG;
  const range = max - min;
  const t = range === 0 ? 0 : (clamp(value, min, max) - min) / range;
  return START_ANGLE_DEG + t * SWEEP_DEG;
}

/** Format a number cleanly: integer when whole, otherwise 1-2 decimals, no raw floating-point strings. */
function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (Object.is(v, -0)) return '0';
  // Round to 2 decimal places max, trim trailing zeros
  const rounded = Math.round(v * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
  // Check if 1 decimal is enough
  const oneDecimal = Math.round(v * 10) / 10;
  if (Math.abs(oneDecimal - rounded) < 0.001) return String(oneDecimal);
  return String(rounded);
}

function inDanger(value: number, zone: { min: number; max: number } | undefined): boolean {
  if (!zone || !Number.isFinite(value)) return false;
  if (!Number.isFinite(zone.min) || !Number.isFinite(zone.max)) return false;
  const lo = Math.min(zone.min, zone.max);
  const hi = Math.max(zone.min, zone.max);
  return value >= lo && value <= hi;
}

export default function AnalogGauge(props: AnalogGaugeProps): JSX.Element {
  const { label, value, min, max, unit, dangerZone, readout } = props;

  const angle = round4(valueToAngle(value, min, max));
  const danger = inDanger(value, dangerZone);
  const needleColor = danger ? '#ef4444' : '#a1a1aa';

  const displayReadout = readout ?? `${formatNumber(value)}${unit ? ` ${unit}` : ''}`;
  const safeValue = Number.isFinite(value) ? value : undefined;

  // Only 3 tick labels: Min, Mid, Max
  const tickLabels = [
    { angle: START_ANGLE_DEG, value: min, label: formatNumber(min) },
    { angle: 0, value: (min + max) / 2, label: formatNumber((min + max) / 2) },
    { angle: END_ANGLE_DEG, value: max, label: formatNumber(max) },
  ];

  return (
    <div className="w-full h-full flex flex-col items-center gap-1">
      {/* Gauge label — HTML text above the SVG dial */}
      <div className="gauge-label font-medium tracking-[0.14em] uppercase text-[#bdae93] mb-0.5 shrink-0">
        {label}
      </div>

      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full min-h-0 flex-1"
        role="meter"
        aria-label={label}
        aria-valuenow={safeValue}
        aria-valuemin={Number.isFinite(min) ? min : undefined}
        aria-valuemax={Number.isFinite(max) ? max : undefined}
        data-testid="analog-gauge"
      >
        {/* Main arc track */}
        <path
          d={(() => {
            const start = pointAt(START_ANGLE_DEG, ARC_RADIUS);
            const end = pointAt(END_ANGLE_DEG, ARC_RADIUS);
            const largeArcFlag = 1; // 240° > 180°
            const sweepFlag = 1;
            return `M ${fmt(start.x)} ${fmt(start.y)} A ${ARC_RADIUS} ${ARC_RADIUS} 0 ${largeArcFlag} ${sweepFlag} ${fmt(end.x)} ${fmt(end.y)}`;
          })()}
          fill="none"
          stroke="var(--gruvbox-bg2)"
          strokeWidth={2}
        />

        {/* Optional danger zone along the arc */}
        {dangerZone && Number.isFinite(dangerZone.min) && Number.isFinite(dangerZone.max) && (() => {
          const lo = clamp(Math.min(dangerZone.min, dangerZone.max), min, max);
          const hi = clamp(Math.max(dangerZone.min, dangerZone.max), min, max);
          if (hi <= lo) return null;
          const startAngle = valueToAngle(lo, min, max);
          const endAngle = valueToAngle(hi, min, max);
          const start = pointAt(startAngle, ARC_RADIUS);
          const end = pointAt(endAngle, ARC_RADIUS);
          const largeArcFlag = Math.abs(endAngle - startAngle) > 180 ? 1 : 0;
          const sweepFlag = endAngle >= startAngle ? 1 : 0;
          return (
            <path
              className="danger-zone"
              d={`M ${fmt(start.x)} ${fmt(start.y)} A ${ARC_RADIUS} ${ARC_RADIUS} 0 ${largeArcFlag} ${sweepFlag} ${fmt(end.x)} ${fmt(end.y)}`}
              fill="none"
              stroke="var(--gruvbox-red)"
              strokeWidth={3}
              aria-hidden="true"
            />
          );
        })()}

        {/* Tick marks at Min, Mid, Max (hairlines on the arc) */}
        <g className="ticks" aria-hidden="true">
          {tickLabels.map((t, i) => {
            const outer = pointAt(t.angle, ARC_RADIUS);
            const inner = pointAt(t.angle, ARC_RADIUS - 8);
            return (
              <g key={i}>
                <line
                  className="tick"
                  x1={fmt(outer.x)}
                  y1={fmt(outer.y)}
                  x2={fmt(inner.x)}
                  y2={fmt(inner.y)}
                  stroke="var(--gruvbox-fg4)"
                  strokeWidth={1}
                />
              </g>
            );
          })}
        </g>

        {/* Tick labels: ONLY 3 — Min, Mid, Max — placed OUTSIDE arc radius (r=72) */}
        <g className="tick-labels" aria-hidden="true">
          {tickLabels.map((t, i) => {
            const pos = pointAt(t.angle, LABEL_RADIUS);
            return (
              <text
                key={i}
                className="tick-label tabular-nums"
                x={fmt(pos.x)}
                y={fmt(pos.y)}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={9}
                fill="var(--gruvbox-fg4)"
                style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 500 }}
              >
                {t.label}
              </text>
            );
          })}
        </g>

        {/* Needle: native SVG line, pivot locked to (100, 87.5) */}
        <line
          className="needle"
          data-testid="needle"
          data-angle={angle}
          data-value={safeValue}
          x1={CENTER_X}
          y1={CENTER_Y}
          x2={CENTER_X}
          y2={CENTER_Y - NEEDLE_LENGTH}
          stroke={needleColor}
          strokeWidth={1.5}
          strokeLinecap="round"
          transform={`rotate(${angle} ${CENTER_X} ${CENTER_Y})`}
        />

        {/* Center hub cap */}
        <circle className="hub" cx={CENTER_X} cy={CENTER_Y} r={4} fill="var(--gruvbox-fg1)" stroke="var(--gruvbox-bg0-hard)" strokeWidth={1} />
      </svg>

      {/* Digital readout: tabular-nums, anchored BELOW pivot at y=148 (well clear of dial) */}
      <div className="gauge-readout tabular-nums font-semibold text-[#fbf1c7] shrink-0 leading-none" data-testid="readout">
        {displayReadout}
      </div>
    </div>
  );
}
