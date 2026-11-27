import type { JSX } from 'react';

/**
 * Synchroscope — pivot-locked SVG synchroscope for RBMK-1000 generator sync.
 *
 * Circular dial (viewBox="0 0 140 140") with a single needle rotating around
 * the center pivot (70, 70) via native SVG `transform="rotate(<deg> 70 70)"`.
 * The needle angle equals `phaseDegrees`, the phase difference between
 * generator and grid; 0° = in sync. Green zone at 0°, red zones at the edges.
 * tabular-nums digital readout of phase degrees. Responsive: `w-full h-full`.
 */
export interface SynchroscopeProps {
  /** Phase difference between generator and grid in degrees; 0° = in sync. */
  phaseDegrees: number;
  /** Optional generator name label. */
  generatorName?: string;
}

const SIZE = 140;
const CENTER = SIZE / 2; // 70 — needle pivot
const DIAL_RADIUS = 66;
const ZONE_RADIUS = 62;
const ZONE_WIDTH = 4;
const NEEDLE_LENGTH = 56;
const SYNC_WINDOW_DEG = 10; // green zone half-width around 0°
const RED_EDGE_DEG = 30; // red zones at the edges (near ±180°)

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

function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (Object.is(v, -0)) return '0';
  const r = Math.round(v * 10) / 10;
  return r === Math.round(r) ? String(Math.round(r)) : String(r);
}

export default function Synchroscope(props: SynchroscopeProps): JSX.Element {
  const { phaseDegrees, generatorName } = props;

  const rawPhase = Number.isFinite(phaseDegrees) ? phaseDegrees : 0;
  const angle = round4(rawPhase); // SVG rotate handles any degree value; 0° = in sync
  const readout = `${formatNumber(rawPhase)}°`;

  return (
    <div className="w-full h-full">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full"
        role="img"
        aria-label={generatorName ? `Synchroscope ${generatorName}` : 'Synchroscope'}
        data-testid="synchroscope"
      >
        {/* dial face */}
        <circle cx={CENTER} cy={CENTER} r={DIAL_RADIUS} fill="#09090b" stroke="#3f3f46" strokeWidth={1} />

        {/* zones: green at 0°, red at edges */}
        <g aria-hidden="true">
          <path
            className="zone zone-green"
            data-testid="green-zone"
            d={arcPath(CENTER, CENTER, ZONE_RADIUS, -SYNC_WINDOW_DEG, SYNC_WINDOW_DEG)}
            fill="none"
            stroke="#22c55e"
            strokeWidth={ZONE_WIDTH}
          />
          <path
            className="zone zone-red"
            data-testid="red-zone"
            d={arcPath(CENTER, CENTER, ZONE_RADIUS, -180, -180 + RED_EDGE_DEG)}
            fill="none"
            stroke="#ef4444"
            strokeWidth={ZONE_WIDTH}
          />
          <path
            className="zone zone-red"
            data-testid="red-zone"
            d={arcPath(CENTER, CENTER, ZONE_RADIUS, 180 - RED_EDGE_DEG, 180)}
            fill="none"
            stroke="#ef4444"
            strokeWidth={ZONE_WIDTH}
          />
        </g>

        {/* 0° sync marker at top (path, not a line — the needle is the only line) */}
        <path className="sync-marker" d={`M ${CENTER} 5 L ${CENTER - 4} 11 L ${CENTER + 4} 11 Z`} fill="#22c55e" aria-hidden="true" />

        {/* generator name */}
        {generatorName && (
          <text className="generator-name" x={CENTER} y={20} textAnchor="middle" dominantBaseline="central" fontSize={8} fill="#e4e4e7">
            {generatorName}
          </text>
        )}

        {/* single needle: native SVG line, pivot locked to (70, 70) */}
        <line
          className="needle stroke-zinc-400"
          data-testid="needle"
          data-angle={angle}
          data-phase={rawPhase}
          x1={CENTER}
          y1={CENTER}
          x2={CENTER}
          y2={CENTER - NEEDLE_LENGTH}
          stroke="#a1a1aa"
          strokeWidth={1.5}
          strokeLinecap="round"
          transform={`rotate(${angle} ${CENTER} ${CENTER})`}
        />

        {/* center hub */}
        <circle className="hub" cx={CENTER} cy={CENTER} r={4} fill="#e4e4e7" stroke="#18181b" strokeWidth={1} />

        {/* tabular-nums digital readout of phase degrees */}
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
          {readout}
        </text>
      </svg>
    </div>
  );
}
