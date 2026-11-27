import type { JSX } from 'react';

/**
 * AnalogGauge — pivot-locked SVG analog gauge for the RBMK-1000 control room.
 *
 * Crisp vector dial inside viewBox="0 0 140 140". Hairline tick marks at
 * regular intervals with tabular-nums numeric labels. The needle is a native
 * SVG <line> rotated with `transform="rotate(<angle> 70 70)"` so it stays
 * strictly locked to the center pivot (cx=70, cy=70). Digital readout in
 * tabular-nums shows value + unit. Needle is zinc-400 by default and red-500
 * while the value sits inside `dangerZone`. Responsive: `w-full h-full`.
 */
export interface AnalogGaugeProps {
  /** Text label rendered on the dial. */
  label: string;
  /** Current reading (used for needle position). */
  value: number;
  /** Scale minimum. */
  min: number;
  /** Scale maximum. */
  max: number;
  /** Unit suffix appended to the digital readout (e.g. "°C", "kW", "%"). */
  unit: string;
  /** Number of tick marks (hairlines) across the scale, ends included. Default 10. */
  tickCount?: number;
  /** Optional danger band in value units; needle turns red-500 while value is inside it. */
  dangerZone?: { min: number; max: number };
  /** Optional formatted readout text for the digital display. If not provided, value is formatted automatically. */
  readout?: string;
}

export type DangerZone = AnalogGaugeProps['dangerZone'];

const SIZE = 140;
const CENTER = SIZE / 2; // 70 — needle pivot
const DIAL_RADIUS = 62; // smaller dial to leave room for labels
const TICK_OUTER_RADIUS = 58;
const TICK_INNER_RADIUS = 52; // hairline ticks
const TICK_LABEL_RADIUS = 44; // labels outside dial, clear of rim
const NEEDLE_LENGTH = 46;
const START_ANGLE_DEG = -135; // min sits at bottom-left
const SWEEP_DEG = 270; // 270° sweep; max sits at bottom-right
const DEFAULT_TICK_COUNT = 5; // fewer, well-spaced ticks

// Needle at rest points straight up (0°); SVG rotate() is clockwise-positive.
// Pivot locked to (70, 70): transform="rotate(<angle> 70 70)".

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
function pointAt(angleDeg: number, radius: number, cx: number = CENTER, cy: number = CENTER): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + radius * Math.sin(rad), y: cy - radius * Math.cos(rad) };
}

/** SVG arc path between two angles (clockwise-increasing) on a circle. */
function arcPath(cx: number, cy: number, radius: number, startAngleDeg: number, endAngleDeg: number): string {
  const start = pointAt(startAngleDeg, radius, cx, cy);
  const end = pointAt(endAngleDeg, radius, cx, cy);
  const largeArcFlag = Math.abs(endAngleDeg - startAngleDeg) > 180 ? 1 : 0;
  const sweepFlag = endAngleDeg >= startAngleDeg ? 1 : 0;
  return `M ${fmt(start.x)} ${fmt(start.y)} A ${radius} ${radius} 0 ${largeArcFlag} ${sweepFlag} ${fmt(end.x)} ${fmt(end.y)}`;
}

/** Map a value to needle angle in degrees; value is clamped to [min, max]. */
function valueToAngle(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return START_ANGLE_DEG;
  const range = max - min;
  const t = range === 0 ? 0 : (clamp(value, min, max) - min) / range;
  return START_ANGLE_DEG + t * SWEEP_DEG;
}

function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (Object.is(v, -0)) return '0';
  const r = Math.round(v * 10) / 10;
  return r === Math.round(r) ? String(Math.round(r)) : String(r);
}

/** Format a tick label: integer when possible, otherwise 1 decimal. */
function formatTick(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const r = Math.round(v * 10) / 10;
  return r === Math.round(r) ? String(Math.round(r)) : String(r);
}

function inDanger(value: number, zone: { min: number; max: number } | undefined): boolean {
  if (!zone || !Number.isFinite(value)) return false;
  if (!Number.isFinite(zone.min) || !Number.isFinite(zone.max)) return false;
  const lo = Math.min(zone.min, zone.max);
  const hi = Math.max(zone.min, zone.max);
  return value >= lo && value <= hi;
}

export default function AnalogGauge(props: AnalogGaugeProps): JSX.Element {
  const { label, value, min, max, unit, tickCount = DEFAULT_TICK_COUNT, dangerZone, readout } = props;

  const angle = round4(valueToAngle(value, min, max));
  const danger = inDanger(value, dangerZone);
  const needleClass = danger ? 'needle stroke-red-500' : 'needle stroke-zinc-400';

  const tickTotal = Math.max(1, Math.round(Number.isFinite(tickCount) ? tickCount : DEFAULT_TICK_COUNT));
  const range = max - min;

  const ticks = Array.from({ length: tickTotal }, (_, i) => {
    const t = tickTotal === 1 ? 0 : i / (tickTotal - 1);
    const tickValue = min + range * t;
    const tickAngle = START_ANGLE_DEG + SWEEP_DEG * t;
    const outer = pointAt(tickAngle, TICK_OUTER_RADIUS);
    const inner = pointAt(tickAngle, TICK_INNER_RADIUS);
    const labelPos = pointAt(tickAngle, TICK_LABEL_RADIUS);
    return { i, tickValue, outer, inner, labelPos };
  });

  // Optional danger band drawn along the rim (value units -> angles).
  let dangerArc: string | null = null;
  if (dangerZone && Number.isFinite(dangerZone.min) && Number.isFinite(dangerZone.max)) {
    const lo = clamp(Math.min(dangerZone.min, dangerZone.max), min, max);
    const hi = clamp(Math.max(dangerZone.min, dangerZone.max), min, max);
    if (hi > lo) {
      dangerArc = arcPath(CENTER, CENTER, DIAL_RADIUS - 2, valueToAngle(lo, min, max), valueToAngle(hi, min, max));
    }
  }

  const displayReadout = readout ?? `${formatNumber(value)}${unit ? ` ${unit}` : ''}`;
  const safeValue = Number.isFinite(value) ? value : undefined;

  return (
    <div className="w-full h-full">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full"
        role="meter"
        aria-label={label}
        aria-valuenow={safeValue}
        aria-valuemin={Number.isFinite(min) ? min : undefined}
        aria-valuemax={Number.isFinite(max) ? max : undefined}
        data-testid="analog-gauge"
      >
        {/* dial face */}
        <circle cx={CENTER} cy={CENTER} r={DIAL_RADIUS} fill="#09090b" stroke="#3f3f46" strokeWidth={1} />

        {/* optional danger zone along the rim */}
        {dangerArc && (
          <path className="danger-zone" d={dangerArc} fill="none" stroke="#ef4444" strokeWidth={3} aria-hidden="true" />
        )}

        {/* hairline ticks + tabular-nums numeric labels */}
        <g className="ticks" aria-hidden="true">
          {ticks.map((t) => (
            <g key={t.i}>
              <line
                className="tick"
                x1={fmt(t.outer.x)}
                y1={fmt(t.outer.y)}
                x2={fmt(t.inner.x)}
                y2={fmt(t.inner.y)}
                stroke="#a1a1aa"
                strokeWidth={1}
              />
              <text
                className="tick-label tabular-nums"
                x={fmt(t.labelPos.x)}
                y={fmt(t.labelPos.y)}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={7}
                fill="#a1a1aa"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {formatTick(t.tickValue)}
              </text>
            </g>
          ))}
        </g>

        {/* label */}
        <text className="gauge-label" x={CENTER} y={16} textAnchor="middle" dominantBaseline="central" fontSize={9} fill="#e4e4e7">
          {label}
        </text>

        {/* needle: native SVG line, pivot locked to (70, 70) */}
        <line
          className={needleClass}
          data-testid="needle"
          data-angle={angle}
          data-value={safeValue}
          x1={CENTER}
          y1={CENTER}
          x2={CENTER}
          y2={CENTER - NEEDLE_LENGTH}
          stroke={danger ? '#ef4444' : '#a1a1aa'}
          strokeWidth={1.5}
          strokeLinecap="round"
          transform={`rotate(${angle} ${CENTER} ${CENTER})`}
        />

        {/* center hub */}
        <circle className="hub" cx={CENTER} cy={CENTER} r={4} fill="#e4e4e7" stroke="#18181b" strokeWidth={1} />

        {/* digital readout: tabular-nums, value + unit */}
        <text
          className="readout tabular-nums"
          data-testid="readout"
          x={CENTER}
          y={100}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={11}
          fill="#fafafa"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {displayReadout}
        </text>
      </svg>
    </div>
  );
}
