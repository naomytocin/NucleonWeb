import { useCallback, useMemo, useRef, useState } from 'react';
import type { CSSProperties, JSX, MouseEvent as ReactMouseEvent } from 'react';

/**
 * RBMKCore — Interactive circular-stepped RBMK-1000 core mimic map.
 *
 * A unique-keyed ~613-cell circular core grid rendered inside a
 * centered, responsive `viewBox="0 0 320 320"` SVG. Every cell is a square
 * channel tile (SVG `<rect>` with `rx="1.5"`) representing a fuel channel or a
 * control-rod position, keyed `key={`${row}-${col}`}` with zero duplicate coordinates.
 *
 * Rod types (control rods): **RR** (manual), **AR** (automatic regulation),
 * **USP** (short bottom-entry absorber), **AZ** (emergency protection /
 * scram). Control-rod cells render live insertion depth (0–100 %) as a
 * crisp vertical fill gauge and expose `data-insertion`. Fuel channels shade
 * a square tile by local void % + power (Local MW) intensity.
 *
 * Hovering any cell draws row/column crosshairs, highlights the row/column,
 * fires `onCellHover`, and floats an absolutely-positioned, dark,
 * `pointer-events-none`, `tabular-nums` tooltip showing Coordinate, Channel/
 * Rod Type, Insertion %, Local MW and Void %.
 *
 * Dark RBMK control-room styling; `rodData` / `channelData` are optional and
 * keyed by `${row}-${col}`.
 */

/** Core lattice size: 29×29 = 841 potential positions. */
export const RBMK_GRID_SIZE = 29;
/** Square SVG viewBox edge. */
export const RBMK_VIEWBOX_SIZE = 320;

/** Control-rod types. */
export const ROD_TYPES = ['RR', 'AR', 'USP', 'AZ'] as const;
export type RodType = (typeof ROD_TYPES)[number];
/** Type string used for ordinary fuel channels. */
export const FUEL_CHANNEL_TYPE = 'FUEL';

/** Per-rod datum: insertion depth percent (0 = withdrawn, 100 = fully inserted). */
export interface RodInfo {
  insertion: number;
  type: string;
}

/** Per-fuel-channel datum: coolant void % and local power (MW). */
export interface ChannelInfo {
  void: number;
  power: number;
}

/** A rendered grid cell. */
export interface RBMKCoreCell {
  row: number;
  col: number;
  /** FUEL or a control-rod type (RR/AR/USP/AZ, or any passed-through string). */
  type: string;
  /** Insertion depth percent for control rods; 0 for fuel. */
  insertion: number;
  /** Coolant void percent (0–100). */
  void: number;
  /** Local power, MW. */
  power: number;
  /** True when this cell is a control-rod position. */
  isRod: boolean;
  /** True when this cell is inside the circular core radius (active channel). */
  isActive: boolean;
}

/** `onCellHover` payload. */
export type RBMKCellHoverPayload = {
  row: number;
  col: number;
  type: string;
  insertion: number;
  void: number;
  power: number;
} | null;

export interface RBMKCoreProps {
  /** Control-rod overrides keyed by `${row}-${col}`. When provided, it is exclusive. */
  rodData?: Record<string, RodInfo>;
  /** Fuel-channel data keyed by `${row}-${col}`. */
  channelData?: Record<string, ChannelInfo>;
  /** Fires with the hovered cell, or `null` on leave. */
  onCellHover?: (cell: RBMKCellHoverPayload) => void;
}

// ---------------------------------------------------------------------------
// Geometry — square cells on an orthogonal 29×29 lattice with circular mask.
// ---------------------------------------------------------------------------

const GRID = RBMK_GRID_SIZE;
const VIEW = RBMK_VIEWBOX_SIZE;
/** Pitch between cell origins. */
const CELL = VIEW / GRID;
/** Inner padding inside each cell. */
const CELL_GAP = CELL * 0.08;
/** Drawable inner width of a cell. */
const CELL_INNER = CELL - 2 * CELL_GAP;
/** Rounded corner radius for square channel tiles. */
const CELL_RX = 1.5;

function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e4) / 1e4;
}

/** `key=`${row}-${col}`` — unique coordinate key. */
export function cellKey(row: number, col: number): string {
  return `${row}-${col}`;
}

/**
 * Square cell rectangle bounds for cell (row, col): inset square with rounded
 * corners, on the orthogonal lattice.
 */
export function cellRect(row: number, col: number): { x: number; y: number; w: number; h: number } {
  const x = round4(col * CELL + CELL_GAP);
  const y = round4(row * CELL + CELL_GAP);
  const s = round4(CELL_INNER);
  return { x, y, w: s, h: s };
}

// ---------------------------------------------------------------------------
// Numbers / colors
// ---------------------------------------------------------------------------

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function safeNumber(v: unknown, fallback: number, min?: number, max?: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  if (min !== undefined && n < min) return min;
  if (max !== undefined && n > max) return max;
  return n;
}

/** Clamp a percentage to 0..100 (non-finite → 0). */
function clampPct(v: unknown): number {
  return safeNumber(v, 0, 0, 100);
}

function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const r = Math.round((v + Number.EPSILON) * 10) / 10;
  return String(Object.is(r, -0) ? 0 : r);
}

function formatPct(v: number): string {
  return `${Math.round(clampPct(v))}%`;
}

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Parse an rgb() or hex string into an RGB array. */
function parseRgbColor(str: string): RGB {
  if (str.startsWith('#')) return hexToRgb(str);
  const m = str.match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/);
  if (m) return [parseInt(m[1]), parseInt(m[2]), parseInt(m[3])];
  return [0, 0, 0];
}

function mix(a: RGB, b: RGB, t: number): RGB {
  const k = clamp(t, 0, 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function rgbString(c: RGB): string {
  return `rgb(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])})`;
}

// Color palette for fuel channels
const FUEL_IDLE: RGB = [11, 42, 30];      // #0b2a1e - dark graphite, idle
const FUEL_WARM: RGB = [180, 83, 9];      // #b45309 - warming amber
const FUEL_HOT: RGB = [220, 38, 38];      // #dc2626 - hot thermal glow
const FUEL_CRITICAL: RGB = [255, 100, 50]; // Critical power
const VOID_STEAM: RGB = [30, 58, 138];    // #1e3a8a - coolant void → steam blue
const CORE_BG: RGB = [9, 9, 11];          // #09090b

/** Fuel-cell fill: thermal ramp by power intensity + void shift. */
export function fuelFill(voidPct: number, powerPct: number): string {
  const v = clampPct(voidPct) / 100;
  const p = clampPct(powerPct) / 100;
  let base = mix(FUEL_IDLE, FUEL_WARM, p);
  base = mix(base, FUEL_HOT, p * p);
  base = mix(base, FUEL_CRITICAL, Math.max(0, p - 0.9) * 10);
  base = mix(base, VOID_STEAM, v * 0.35);
  return rgbString(base);
}

const ROD_COLORS: Record<string, RGB> = {
  RR: [245, 158, 11],   // amber — manual control
  AR: [34, 211, 238],   // cyan — automatic regulation
  USP: [167, 139, 250], // violet — short bottom-entry
  AZ: [239, 68, 68],    // red — emergency protection / scram
};

function rodRgb(type: string): RGB {
  return ROD_COLORS[type.toUpperCase()] ?? [228, 228, 231];
}

// ---------------------------------------------------------------------------
// Default rod layout — realistic sparse control-rod lattice when `rodData`
// is not supplied. Spacing-3 orthogonal lattice cycling RR/AR/USP/AZ.
// ---------------------------------------------------------------------------

function buildDefaultRods(): Record<string, RodInfo> {
  const rods: Record<string, RodInfo> = {};
  let i = 0;
  for (let row = 1; row < GRID; row += 3) {
    for (let col = 1; col < GRID; col += 3) {
      const type = ROD_TYPES[i % ROD_TYPES.length];
      rods[cellKey(row, col)] = { insertion: 0, type };
      i++;
    }
  }
  return rods;
}

// ---------------------------------------------------------------------------
// Cell model — only cells inside circular radius are active/rendered.
// ---------------------------------------------------------------------------

function buildCells(
  rodData: Record<string, RodInfo> | undefined,
  channelData: Record<string, ChannelInfo> | undefined,
): RBMKCoreCell[] {
  const rodMap = rodData ?? buildDefaultRods();
  const cells: RBMKCoreCell[] = [];
  const CENTER = 14; // center of 29×29 grid (0-indexed)
  const MAX_RADIUS = 13.6; // normalized radius 1.0 corresponds to distance 14
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      // Circular radius mask: cells outside normalized radius 1.0 are
      // OMITTED entirely (not rendered at all).
      const dr = row - CENTER;
      const dc = col - CENTER;
      const dist = Math.sqrt(dr * dr + dc * dc);
      const isActive = dist <= MAX_RADIUS;

      if (!isActive) continue; // Skip corner cells completely

      const key = cellKey(row, col);
      const rod = rodMap[key];
      const type = rod ? (rod.type ? String(rod.type) : 'RR') : FUEL_CHANNEL_TYPE;
      const isRod = Boolean(rod) && type.toUpperCase() !== FUEL_CHANNEL_TYPE;
      const insertion = isRod ? clampPct(rod?.insertion) : 0;
      const ch = channelData?.[key];
      const voided = clampPct(ch?.void ?? 0);
      const power = safeNumber(ch?.power ?? 0, 0, 0);
      cells.push({
        row,
        col,
        type,
        insertion,
        void: voided,
        power,
        isRod,
        isActive: true,
      });
    }
  }
  return cells;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

interface HoverState {
  cell: RBMKCoreCell;
  left: number;
  top: number;
}

export function RBMKCore(props: RBMKCoreProps): JSX.Element {
  const { rodData, channelData, onCellHover } = props;

  const wrapperRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<HoverState | null>(null);

  const cells = useMemo(() => buildCells(rodData, channelData), [rodData, channelData]);

  const handleEnter = useCallback(
    (event: ReactMouseEvent<SVGRectElement>, cell: RBMKCoreCell) => {
      let left = 8;
      let top = 8;
      const wrapper = wrapperRef.current;
      const target = event.currentTarget;
      if (wrapper && target && typeof target.getBoundingClientRect === 'function') {
        const wr = wrapper.getBoundingClientRect();
        const tr = target.getBoundingClientRect();
        left = tr.left - wr.left + tr.width + 8;
        top = tr.top - wr.top;
      }
      setHovered({ cell, left, top });
      onCellHover?.({
        row: cell.row,
        col: cell.col,
        type: cell.type,
        insertion: cell.insertion,
        void: cell.void,
        power: cell.power,
      });
    },
    [onCellHover],
  );

  const handleLeave = useCallback(() => {
    setHovered(null);
    onCellHover?.(null);
  }, [onCellHover]);

  const hoveredCell = hovered?.cell ?? null;
  const hoveredKey = hoveredCell ? cellKey(hoveredCell.row, hoveredCell.col) : null;

  // Crosshair geometry at the hovered cell center.
  const crossX = hoveredCell ? (hoveredCell.col + 0.5) * CELL : 0;
  const crossY = hoveredCell ? (hoveredCell.row + 0.5) * CELL : 0;

  return (
    <div
      ref={wrapperRef}
      className="relative w-full h-full bg-grid-subtle"
      data-testid="rbmk-core"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        className="w-full h-full max-h-full aspect-square mx-auto"
        role="img"
        aria-label="RBMK-1000 reactor core mimic map, circular core ~613 channels"
        data-testid="rbmk-core-svg"
      >
        {/* Core background — obsidian fills the entire viewBox; inactive margin shows this */}
        <rect x={0} y={0} width={VIEW} height={VIEW} fill={rgbString(CORE_BG)} />

        {/* Circular core boundary */}
        <circle
          cx={VIEW / 2}
          cy={VIEW / 2}
          r={VIEW / 2 * 0.98}
          fill="none"
          stroke="var(--color-border-strong)"
          strokeWidth={1}
          strokeDasharray="4 4"
          opacity="0.3"
          pointerEvents="none"
        />

        {/* Row/column crosshairs for the hovered cell */}
        {hoveredCell && (
          <g className="rbmk-crosshairs" aria-hidden="true">
            <rect
              className="rbmk-crosshair-row"
              data-crosshair="row"
              x={0}
              y={hoveredCell.row * CELL}
              width={VIEW}
              height={CELL}
              fill="var(--color-text)"
              fillOpacity={0.03}
              pointerEvents="none"
            />
            <rect
              className="rbmk-crosshair-col"
              data-crosshair="col"
              x={hoveredCell.col * CELL}
              y={0}
              width={CELL}
              height={VIEW}
              fill="var(--color-text)"
              fillOpacity={0.03}
              pointerEvents="none"
            />
            <line
              className="rbmk-crosshair-line rbmk-crosshair-line-col"
              x1={crossX}
              y1={0}
              x2={crossX}
              y2={VIEW}
              stroke="var(--color-text)"
              strokeWidth={0.5}
              strokeDasharray="3 3"
              strokeOpacity="0.2"
              pointerEvents="none"
            />
            <line
              className="rbmk-crosshair-line rbmk-crosshair-line-row"
              x1={0}
              y1={crossY}
              x2={VIEW}
              y2={crossY}
              stroke="var(--color-text)"
              strokeWidth={0.5}
              strokeDasharray="3 3"
              strokeOpacity="0.2"
              pointerEvents="none"
            />
          </g>
        )}

        {/* ~613 unique-keyed square channel tiles with rounded corners */}
        {cells.map((cell) => {
          const key = cellKey(cell.row, cell.col);
          const rect = cellRect(cell.row, cell.col);
          const isHovered = hoveredKey === key;
          const inRow = hoveredCell?.row === cell.row;
          const inCol = hoveredCell?.col === cell.col;
          const insertionPct = clampPct(cell.insertion);

          const rod = cell.isRod;
          // Compute base fill as RGB array
          let baseFillRGB: RGB;
          if (rod) {
            const rgb = rodRgb(cell.type);
            baseFillRGB = mix(rgb, CORE_BG, 0.45);
          } else {
            baseFillRGB = parseRgbColor(fuelFill(cell.void, cell.power));
          }
          const fill = rgbString(baseFillRGB);
          const stroke = rod
            ? rgbString(rodRgb(cell.type))
            : 'var(--color-border)';

          const className = [
            'rbmk-cell',
            rod ? 'rbmk-cell-rod' : 'rbmk-cell-fuel',
            rod ? `rbmk-rod-type-${cell.type.toLowerCase()}` : 'rbmk-rod-type-none',
            `rbmk-type-${cell.type.toLowerCase()}`,
            inRow ? 'rbmk-in-row' : '',
            inCol ? 'rbmk-in-col' : '',
            isHovered ? 'rbmk-hovered' : '',
            inRow || inCol ? 'rbmk-crosshair' : '',
          ]
            .filter(Boolean)
            .join(' ');

          const style: CSSProperties & { '--insertion'?: string; '--void'?: string; '--power'?: string } = {
            '--insertion': String(insertionPct),
            '--void': String(Math.round(clampPct(cell.void))),
            '--power': String(round4(cell.power)),
            cursor: 'pointer',
          };

          const nodes = [
            <rect
              key={key}
              data-key={key}
              data-row={cell.row}
              data-col={cell.col}
              data-type={cell.type}
              data-insertion={insertionPct}
              data-rod={rod ? 'true' : 'false'}
              data-testid="rbmk-cell"
              className={className}
              x={rect.x}
              y={rect.y}
              width={rect.w}
              height={rect.h}
              rx={CELL_RX}
              fill={fill}
              stroke={isHovered ? 'var(--color-text)' : stroke}
              strokeWidth={isHovered ? 1.5 : 0.5}
              vectorEffect="non-scaling-stroke"
              style={style}
              role="gridcell"
              aria-label={`${key} ${cell.type}${rod ? ` insertion ${formatPct(insertionPct)}` : ''}`}
              onMouseEnter={(event) => handleEnter(event, cell)}
              onMouseLeave={handleLeave}
            >
              <title>{`R${cell.row} C${cell.col} · ${cell.type}`}</title>
            </rect>,
          ];

          // Control-rod cells: crisp vertical fill gauge showing live insertion depth.
          // 0% withdrawn = bright color indicator at top, 100% inserted = recessed dark slot (fill from bottom).
          if (rod) {
            const s = rect.w; // CELL_INNER
            const x0 = rect.x;
            const y0 = rect.y;
            const gaugeW = round4(s * 0.35);
            const gaugeX = round4(x0 + (s - gaugeW) * 0.5);
            const gaugeY = round4(y0 + s * 0.1);
            const gaugeH = round4(s * 0.8);
            const fillH = round4((gaugeH * insertionPct) / 100);
            const fillY = round4(gaugeY + gaugeH - fillH); // fill from bottom up
            const barColor = rgbString(rodRgb(cell.type));
            const trackColor = rgbString(mix(rodRgb(cell.type), CORE_BG, 0.75));

            nodes.push(
              <rect
                key={`${key}::insertion-track`}
                className="rbmk-insertion-track"
                x={gaugeX}
                y={gaugeY}
                width={gaugeW}
                height={gaugeH}
                rx={round4(gaugeW * 0.25)}
                fill={trackColor}
                stroke="var(--color-border)"
                strokeWidth={0.25}
                pointerEvents="none"
                aria-hidden="true"
              />,
            );
            nodes.push(
              <rect
                key={`${key}::insertion`}
                className="rbmk-insertion"
                data-insertion={insertionPct}
                x={gaugeX}
                y={fillY}
                width={gaugeW}
                height={Math.max(0, fillH)}
                rx={round4(gaugeW * 0.25)}
                fill={barColor}
                pointerEvents="none"
                aria-hidden="true"
              />,
            );
          }

          return nodes;
        })}
      </svg>

      {/* Floating tooltip: absolute, dark, pointer-events-none, tabular-nums. */}
      {hoveredCell && hovered && (
        <div
          className="tooltip animate-fade-in"
          style={{
            left: hovered.left,
            top: hovered.top,
            fontVariantNumeric: 'tabular-nums',
            pointerEvents: 'none',
          }}
          role="tooltip"
          data-testid="rbmk-tooltip"
        >
          <div className="mb-2 pb-2 border-b border-[var(--color-border)] font-semibold uppercase tracking-wider text-[var(--color-text-dim)]">
            RBMK-1000 · {hoveredCell.isRod ? 'Control Rod' : 'Fuel Channel'}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 tabular-nums">
            <dt className="text-[var(--color-text-muted)]">Coordinate</dt>
            <dd className="text-[var(--color-text)]" data-testid="tooltip-coordinate">
              R{hoveredCell.row} C{hoveredCell.col} · {cellKey(hoveredCell.row, hoveredCell.col)}
            </dd>

            <dt className="text-[var(--color-text-muted)]">Channel/Rod Type</dt>
            <dd className="text-[var(--color-text)]" data-testid="tooltip-type">
              {hoveredCell.type}
            </dd>

            <dt className="text-[var(--color-text-muted)]">Insertion %</dt>
            <dd className="text-[var(--color-text)]" data-testid="tooltip-insertion">
              {formatPct(hoveredCell.insertion)}
            </dd>

            <dt className="text-[var(--color-text-muted)]">Local MW</dt>
            <dd className="text-[var(--color-text)]" data-testid="tooltip-power">
              {formatNumber(hoveredCell.power)}
            </dd>

            <dt className="text-[var(--color-text-muted)]">Void %</dt>
            <dd className="text-[var(--color-text)]" data-testid="tooltip-void">
              {formatPct(hoveredCell.void)}
            </dd>
          </dl>
        </div>
      )}
    </div>
  );
}

export default RBMKCore;