import type { JSX } from 'react';

/**
 * Synchroscope — Refined minimalist synchroscope for RBMK-1000 generator sync.
 *
 * Circular dial (viewBox="0 0 200 175") with a single needle rotating around
 * center pivot (100, 87.5) via native SVG `transform="rotate(<deg> 100 87.5)"`.
 * Needle angle equals `phaseDegrees`; 0° = in sync at top.
 * Generator badge (TG-1/TG-2) placed OUTSIDE needle sweep radius so needle
 * never overlaps text.
 * Green zone at 0°, red zones at edges.
 * tabular-nums digital phase readout below dial.
 * Responsive w-full h-full.
 */

export interface SynchroscopeProps {
  /** Phase difference between generator and grid in degrees; 0° = in sync. */
  phaseDegrees: number;
  /** Optional generator name badge (e.g., "TG-1", "TG-2"). Placed outside sweep radius. */
  generatorName?: string;
  /** Size variant */
  size?: 'default' | 'compact' | 'large';
}

const VIEWBOX_WIDTH = 200;
const VIEWBOX_HEIGHT = 175;
const CENTER_X = VIEWBOX_WIDTH / 2; // 100 — needle pivot
const CENTER_Y = 87.5; // pivot point, leaving room below for readout
const DIAL_RADIUS = 62; // smaller dial to leave room for labels
const ZONE_RADIUS = 58;
const ZONE_WIDTH = 5;
const NEEDLE_LENGTH = 46; // reaches near dial edge
const SYNC_WINDOW_DEG = 10; // green zone half-width around 0°
const RED_EDGE_DEG = 30; // red zones at the edges (near ±180°)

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
  const { phaseDegrees, generatorName, size = 'default' } = props;

  const rawPhase = Number.isFinite(phaseDegrees) ? phaseDegrees : 0;
  const angle = round4(rawPhase); // SVG rotate handles any degree value; 0° = in sync
  const readout = `${formatNumber(rawPhase)}°`;

  const sizeClasses = {
    default: 'w-full h-full',
    compact: 'w-full h-full max-w-[160px]',
    large: 'w-full h-full max-w-[280px]',
  }[size];

  return (
    <div className={`flex flex-col items-center gap-1.5 ${sizeClasses}`} data-testid="synchroscope">
      {/* Generator name badge OUTSIDE needle sweep radius */}
      {generatorName && (
        <div className="text-[10px] font-medium tracking-wider uppercase text-[var(--color-text-muted)] mb-0.5">
          {generatorName}
        </div>
      )}

      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full"
        role="img"
        aria-label={generatorName ? `Synchroscope ${generatorName}` : 'Synchroscope'}
        data-testid="synchroscope-svg"
      >
        {/* Dial face */}
        <circle
          cx={CENTER_X}
          cy={CENTER_Y}
          r={DIAL_RADIUS}
          className="synchro-dial"
        />

        {/* Zones: green at 0°, red at edges */}
        <g aria-hidden="true">
          <path
            className="synchro-zone-green"
            data-testid="green-zone"
            d={arcPath(CENTER_X, CENTER_Y, ZONE_RADIUS, -SYNC_WINDOW_DEG, SYNC_WINDOW_DEG)}
            strokeLinecap="round"
          />
          <path
            className="synchro-zone-red"
            data-testid="red-zone-left"
            d={arcPath(CENTER_X, CENTER_Y, ZONE_RADIUS, -180, -180 + RED_EDGE_DEG)}
            strokeLinecap="round"
          />
          <path
            className="synchro-zone-red"
            data-testid="red-zone-right"
            d={arcPath(CENTER_X, CENTER_Y, ZONE_RADIUS, 180 - RED_EDGE_DEG, 180)}
            strokeLinecap="round"
          />
        </g>

        {/* 0° sync marker at top */}
        <path
          className="synchro-marker"
          d={`M ${CENTER_X} 5 L ${CENTER_X - 4} 11 L ${CENTER_X + 4} 11 Z`}
          aria-hidden="true"
        />

        {/* Tick marks at 30° intervals */}
        <g aria-hidden="true" stroke="var(--color-gauge-tick)" strokeWidth={0.5}>
          {[-150, -120, -90, -60, -30, 30, 60, 90, 120, 150].map((tickAngle, i) => {
            const outer = pointAt(tickAngle, DIAL_RADIUS);
            const inner = pointAt(tickAngle, DIAL_RADIUS - 6);
            return (
              <line
                key={`tick-${i}`}
                x1={fmt(outer.x)}
                y1={fmt(outer.y)}
                x2={fmt(inner.x)}
                y2={fmt(inner.y)}
              />
            );
          })}
        </g>

        {/* Major tick marks at 90° intervals with labels */}
        <g aria-hidden="true" stroke="var(--color-text-muted)" strokeWidth={1}>
          {[-90, 90, 180].map((tickAngle, i) => {
            const outer = pointAt(tickAngle, DIAL_RADIUS);
            const inner = pointAt(tickAngle, DIAL_RADIUS - 10);
            return (
              <g key={`major-tick-${i}`}>
                <line
                  x1={fmt(outer.x)}
                  y1={fmt(outer.y)}
                  x2={fmt(inner.x)}
                  y2={fmt(inner.y)}
                  strokeWidth={1.5}
                />
              </g>
            );
          })}
        </g>

        {/* Tick labels at 90° intervals */}
        <g className="tick-labels" aria-hidden="true">
          {[-90, 90, 180].map((tickAngle, i) => {
            const pos = pointAt(tickAngle, DIAL_RADIUS + 8);
            const label = tickAngle === 180 ? '180°' : `${Math.abs(tickAngle)}°`;
            return (
              <text
                key={`label-${i}`}
                x={fmt(pos.x)}
                y={fmt(pos.y)}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={8}
                fill="var(--color-text-dim)"
                fontFamily="var(--font-mono)"
                fontWeight={500}
              >
                {label}
              </text>
            );
          })}
        </g>

        {/* Single needle: native SVG line, pivot locked to (100, 87.5) */}
        <line
          className="synchro-needle"
          data-testid="needle"
          data-angle={angle}
          data-phase={rawPhase}
          x1={CENTER_X}
          y1={CENTER_Y}
          x2={CENTER_X}
          y2={CENTER_Y - NEEDLE_LENGTH}
          style={{
            transform: `rotate(${angle}deg)`,
            transformOrigin: `${CENTER_X}px ${CENTER_Y}px`,
            transition: 'transform 0.1s ease-out',
          }}
        />

        {/* Center hub */}
        <circle className="synchro-hub" cx={CENTER_X} cy={CENTER_Y} r={5} />

        {/* Tabular-nums digital phase readout below dial */}
        <text
          className="synchro-readout"
          data-testid="readout"
          x={CENTER_X}
          y={148}
          textAnchor="middle"
          dominantBaseline="central"
        >
          {readout}
        </text>
      </svg>
    </div>
  );
}