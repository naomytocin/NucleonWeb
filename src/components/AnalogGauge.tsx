import type { JSX } from 'react';

/**
 * AnalogGauge — clean minimalist analog gauge for the RBMK-1000 control room.
 *
 * `viewBox="0 0 200 175"` with the SVG dial only (arc, value arc, ticks,
 * needle, hub). Label and digital readout are HTML elements above/below the
 * SVG so text never collides with the dial.
 *
 * Arc spans -120° to +120° (top-centered). Three tick labels (Min / Mid / Max)
 * sit outside the arc radius. The needle is a single SVG <line> rotated about
 * the fixed pivot (100, 87.5). Colors come from the active theme tokens.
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
  /** Optional danger band in value units; needle turns danger-colored inside it. */
  dangerZone?: { min: number; max: number };
  /** Optional formatted readout text for the digital display. If not provided, value is formatted automatically. */
  readout?: string;
}

export type DangerZone = AnalogGaugeProps['dangerZone'];

const VIEWBOX_WIDTH = 200;
const VIEWBOX_HEIGHT = 175;
const CENTER_X = VIEWBOX_WIDTH / 2; // 100
const CENTER_Y = 87.5; // pivot point, leaving room below for readout
const ARC_RADIUS = 58; // main arc radius
const LABEL_RADIUS = 73; // tick labels placed OUTSIDE arc radius
const NEEDLE_LENGTH = 48; // needle reaches near arc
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

/** SVG arc path on the dial circle between two angles. */
function arcPath(startAngle: number, endAngle: number, radius: number): string {
  const start = pointAt(startAngle, radius);
  const end = pointAt(endAngle, radius);
  const largeArcFlag = Math.abs(endAngle - startAngle) > 180 ? 1 : 0;
  const sweepFlag = endAngle >= startAngle ? 1 : 0;
  return `M ${fmt(start.x)} ${fmt(start.y)} A ${radius} ${radius} 0 ${largeArcFlag} ${sweepFlag} ${fmt(end.x)} ${fmt(end.y)}`;
}

/** Format a number cleanly: integer when whole, otherwise 1-2 decimals. */
function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (Object.is(v, -0)) return '0';
  const rounded = Math.round(v * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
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
  const displayReadout = readout ?? `${formatNumber(value)}${unit ? ` ${unit}` : ''}`;
  const safeValue = Number.isFinite(value) ? value : undefined;

  // Only 3 tick labels: Min, Mid, Max
  const tickLabels = [
    { angle: START_ANGLE_DEG, label: formatNumber(min) },
    { angle: 0, label: formatNumber((min + max) / 2) },
    { angle: END_ANGLE_DEG, label: formatNumber(max) },
  ];

  return (
    <div className="w-full h-full min-h-0 flex flex-col items-center gap-0.5 px-2 py-1">
      {/* Gauge label — HTML text above the SVG dial */}
      <div className="shrink-0 text-[10px] font-medium tracking-[0.14em] uppercase text-[var(--fg-muted)] leading-none pt-1">
        {label}
      </div>

      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full min-h-0 flex-1 overflow-visible"
        role="meter"
        aria-label={label}
        aria-valuenow={safeValue}
        aria-valuemin={Number.isFinite(min) ? min : undefined}
        aria-valuemax={Number.isFinite(max) ? max : undefined}
        data-testid="analog-gauge"
      >
        {/* Main arc track */}
        <path
          className="gauge-track"
          d={arcPath(START_ANGLE_DEG, END_ANGLE_DEG, ARC_RADIUS)}
          fill="none"
          strokeWidth={2}
        />

        {/* Value arc from min to the current reading */}
        {Math.abs(angle - START_ANGLE_DEG) > 0.4 && (
          <path
            className={danger ? 'gauge-value-arc gauge-value-arc--danger' : 'gauge-value-arc'}
            d={arcPath(START_ANGLE_DEG, angle, ARC_RADIUS)}
            fill="none"
            strokeWidth={3}
            aria-hidden="true"
          />
        )}

        {/* Optional danger zone along the arc */}
        {dangerZone &&
          Number.isFinite(dangerZone.min) &&
          Number.isFinite(dangerZone.max) &&
          (() => {
            const lo = clamp(Math.min(dangerZone.min, dangerZone.max), min, max);
            const hi = clamp(Math.max(dangerZone.min, dangerZone.max), min, max);
            if (hi <= lo) return null;
            const startAngle = valueToAngle(lo, min, max);
            const endAngle = valueToAngle(hi, min, max);
            return (
              <path
                className="danger-zone gauge-danger"
                d={arcPath(startAngle, endAngle, ARC_RADIUS)}
                fill="none"
                strokeWidth={3}
                strokeLinecap="butt"
                aria-hidden="true"
              />
            );
          })()}

        {/* Tick marks at Min, Mid, Max */}
        <g className="ticks" aria-hidden="true">
          {tickLabels.map((t, i) => {
            const outer = pointAt(t.angle, ARC_RADIUS + 4);
            const inner = pointAt(t.angle, ARC_RADIUS - 4);
            return (
              <line
                key={i}
                className="tick gauge-tick"
                x1={fmt(outer.x)}
                y1={fmt(outer.y)}
                x2={fmt(inner.x)}
                y2={fmt(inner.y)}
                strokeWidth={1}
              />
            );
          })}
        </g>

        {/* Tick labels: ONLY 3 — Min, Mid, Max — placed outside the arc */}
        <g className="tick-labels" aria-hidden="true">
          {tickLabels.map((t, i) => {
            const pos = pointAt(t.angle, LABEL_RADIUS);
            return (
              <text
                key={i}
                className="tick-label gauge-tick-label tabular-nums"
                x={fmt(pos.x)}
                y={fmt(pos.y)}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={9}
                style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 500 }}
              >
                {t.label}
              </text>
            );
          })}
        </g>

        {/* Needle: native SVG line, pivot locked to (100, 87.5) */}
        <line
          className={danger ? 'needle gauge-needle gauge-needle--danger' : 'needle gauge-needle'}
          data-testid="needle"
          data-danger={danger ? 'true' : 'false'}
          data-angle={angle}
          data-value={safeValue}
          x1={CENTER_X}
          y1={CENTER_Y}
          x2={CENTER_X}
          y2={CENTER_Y - NEEDLE_LENGTH}
          strokeWidth={2}
          strokeLinecap="round"
          transform={`rotate(${angle} ${CENTER_X} ${CENTER_Y})`}
        />

        {/* Center hub cap */}
        <circle className="hub gauge-hub" cx={CENTER_X} cy={CENTER_Y} r={3.5} strokeWidth={1} />
      </svg>

      {/* Digital readout anchored BELOW the dial */}
      <div className="shrink-0 tabular-nums text-[13px] font-semibold leading-none text-[var(--fg-strong)] pb-0.5" data-testid="readout">
        {displayReadout}
      </div>
    </div>
  );
}
