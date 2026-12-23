import type { JSX } from 'react';

/**
 * Synchroscope — clean minimalist synchroscope for RBMK-1000 generator sync.
 *
 * Circular dial (`viewBox="0 0 200 175"`) with a single needle rotating around
 * center pivot (100, 87.5) via native SVG `transform="rotate(<deg> 100 87.5)"`.
 * Needle angle equals `phaseDegrees`; 0° = in sync at top.
 * Green zone at 0°, red zones at the edges, tick marks every 30°.
 * Generator badge and tabular-nums phase readout are HTML outside the dial.
 */
export interface SynchroscopeProps {
  /** Phase difference between generator and grid in degrees; 0° = in sync. */
  phaseDegrees: number;
  /** Optional generator name badge (e.g., "TG-1", "TG-2"). */
  generatorName?: string;
}

const VIEWBOX_WIDTH = 200;
const VIEWBOX_HEIGHT = 175;
const CENTER_X = VIEWBOX_WIDTH / 2; // 100 — needle pivot
const CENTER_Y = 87.5; // pivot point
const DIAL_RADIUS = 54;
const ZONE_RADIUS = 47;
const ZONE_WIDTH = 4;
const NEEDLE_LENGTH = 40;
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

/** SVG arc path between two angles on a circle. */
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

const TICK_ANGLES = [-150, -120, -90, -60, -30, 30, 60, 90, 120, 150];

export default function Synchroscope(props: SynchroscopeProps): JSX.Element {
  const { phaseDegrees, generatorName } = props;

  const rawPhase = Number.isFinite(phaseDegrees) ? phaseDegrees : 0;
  const angle = round4(rawPhase);
  const inSync = Math.abs(rawPhase) <= SYNC_WINDOW_DEG;
  const readout = `${formatNumber(rawPhase)}°`;

  return (
    <div className="w-full h-full min-h-0 flex flex-col items-center gap-0.5">
      {/* Generator name badge OUTSIDE needle sweep radius */}
      {generatorName && (
        <div className="shrink-0 text-[10px] font-medium tracking-[0.14em] uppercase text-[var(--fg-muted)] leading-none pt-1">
          {generatorName}
        </div>
      )}

      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
        className="block w-full h-full min-h-0 flex-1"
        role="img"
        aria-label={generatorName ? `Synchroscope ${generatorName}` : 'Synchroscope'}
        data-testid="synchroscope"
        data-in-sync={inSync ? 'true' : 'false'}
      >
        {/* dial face */}
        <circle className="synchro-dial" cx={CENTER_X} cy={CENTER_Y} r={DIAL_RADIUS} strokeWidth={1} />

        {/* minor ticks every 30° (paths, not lines, so the needle stays the only <line>) */}
        <g aria-hidden="true">
          {TICK_ANGLES.map((deg) => {
            const a = pointAt(deg, ZONE_RADIUS - 3);
            const b = pointAt(deg, ZONE_RADIUS - 8);
            return (
              <path
                key={deg}
                className="synchro-tick"
                d={`M ${fmt(a.x)} ${fmt(a.y)} L ${fmt(b.x)} ${fmt(b.y)}`}
                fill="none"
                strokeWidth={1}
              />
            );
          })}
        </g>

        {/* zones: green at 0°, red at edges */}
        <g aria-hidden="true">
          <path
            className="zone zone-green synchro-zone-green"
            data-testid="green-zone"
            d={arcPath(CENTER_X, CENTER_Y, ZONE_RADIUS, -SYNC_WINDOW_DEG, SYNC_WINDOW_DEG)}
            fill="none"
            strokeWidth={ZONE_WIDTH}
            strokeLinecap="round"
          />
          <path
            className="zone zone-red synchro-zone-red"
            data-testid="red-zone"
            d={arcPath(CENTER_X, CENTER_Y, ZONE_RADIUS, -180, -180 + RED_EDGE_DEG)}
            fill="none"
            strokeWidth={ZONE_WIDTH}
          />
          <path
            className="zone zone-red synchro-zone-red"
            data-testid="red-zone"
            d={arcPath(CENTER_X, CENTER_Y, ZONE_RADIUS, 180 - RED_EDGE_DEG, 180)}
            fill="none"
            strokeWidth={ZONE_WIDTH}
          />
        </g>

        {/* 0° sync marker at top */}
        <path
          className="sync-marker synchro-marker"
          d={`M ${CENTER_X} 23 L ${CENTER_X - 4} 29 L ${CENTER_X + 4} 29 Z`}
          aria-hidden="true"
        />

        {/* single needle: native SVG line, pivot locked to (100, 87.5) */}
        <line
          className={inSync ? 'needle synchro-needle synchro-needle--sync' : 'needle synchro-needle'}
          data-testid="needle"
          data-angle={angle}
          data-phase={rawPhase}
          x1={CENTER_X}
          y1={CENTER_Y}
          x2={CENTER_X}
          y2={CENTER_Y - NEEDLE_LENGTH}
          strokeWidth={2}
          strokeLinecap="round"
          transform={`rotate(${angle} ${CENTER_X} ${CENTER_Y})`}
        />

        {/* center hub */}
        <circle className="hub synchro-hub" cx={CENTER_X} cy={CENTER_Y} r={3.5} strokeWidth={1} />
      </svg>

      {/* tabular-nums digital phase readout below the dial */}
      <div
        className="shrink-0 tabular-nums text-[13px] font-semibold leading-none text-[var(--fg-strong)] pb-0.5"
        data-testid="readout"
      >
        {readout}
      </div>
    </div>
  );
}
