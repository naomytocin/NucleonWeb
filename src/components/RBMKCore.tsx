import { useCallback, useMemo, useRef, useState } from 'react';
import type { CSSProperties, JSX, MouseEvent as ReactMouseEvent } from 'react';

/**
 * RBMKCore — interactive 29×29 orthogonal RBMK-1000 core mimic map.
 *
 * A unique-keyed 29×29 stepped-octagonal channel grid rendered inside a
 * centered, responsive `viewBox="0 0 320 320"` SVG. Every cell is a stepped
 * octagon (SVG `<polygon>`) representing a fuel channel or a control-rod
 * position, keyed `key={`${row}-${col}`}` with zero duplicate coordinates.
 *
 * Rod types (control rods): **RR** (manual), **AR** (automatic regulation),
 * **USP** (short bottom-entry absorber), **AZ** (emergency protection /
 * scram). Control-rod cells render live insertion depth (0–100 %) as a
 * bottom fill bar and expose `data-insertion`. Fuel channels shade a stepped
 * octagon by local void % + power (Local MW) intensity.
 *
 * Hovering any cell draws row/column crosshairs, highlights the row/column,
 * fires `onCellHover`, and floats an absolutely-positioned, dark,
 * `pointer-events-none`, `tabular-nums` tooltip showing Coordinate, Channel/
 * Rod Type, Insertion %, Local MW and Void %.
 *
 * Dark RBMK control-room styling; `rodData` / `channelData` are optional and
 * keyed by `${row}-${col}`.
 */

/** Core lattice size: 29×29 = 841 channels. */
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
// Geometry — stepped octagonal cells on an orthogonal 29×29 lattice.
// ---------------------------------------------------------------------------

const GRID = RBMK_GRID_SIZE;
const VIEW = RBMK_VIEWBOX_SIZE;
/** Pitch between cell origins. */
const CELL = VIEW / GRID;
/** Inner padding inside each cell. */
const CELL_GAP = CELL * 0.08;
/** Drawable inner width of a cell. */
const CELL_INNER = CELL - 2 * CELL_GAP;
/** Corner chamfer of the stepped octagon. */
const CORNER_CUT = CELL_INNER * 0.3;

function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e4) / 1e4;
}

/** `key=`${row}-${col}`` — unique coordinate key. */
export function cellKey(row: number, col: number): string {
  return `${row}-${col}`;
}

/**
 * Stepped-octagon polygon `points` for cell (row, col): a square with clipped
 * corners (octagonal), inset by a small gap, on the orthogonal lattice.
 */
export function steppedOctagonPoints(row: number, col: number): string {
  const x = col * CELL + CELL_GAP;
  const y = row * CELL + CELL_GAP;
  const s = CELL_INNER;
  const c = CORNER_CUT;
  return [
    `${round4(x + c)},${round4(y)}`,
    `${round4(x + s - c)},${round4(y)}`,
    `${round4(x + s)},${round4(y + c)}`,
    `${round4(x + s)},${round4(y + s - c)}`,
    `${round4(x + s - c)},${round4(y + s)}`,
    `${round4(x + c)},${round4(y + s)}`,
    `${round4(x)},${round4(y + s - c)}`,
    `${round4(x)},${round4(y + c)}`,
  ].join(' ');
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

const FUEL_IDLE: RGB = hexToRgb('#0b2a1e'); // dark emerald, idle
const FUEL_AMBER: RGB = hexToRgb('#b45309'); // warming
const FUEL_HOT: RGB = hexToRgb('#dc2626'); // hot
const VOID_STEAM: RGB = hexToRgb('#1e3a8a'); // coolant void → steam blue
const CORE_BG: RGB = hexToRgb('#09090b');

/** Fuel-cell fill: thermal ramp by power intensity + void shift. */
export function fuelFill(voidPct: number, powerPct: number): string {
  const v = clampPct(voidPct) / 100;
  const p = clampPct(powerPct) / 100;
  let base = mix(FUEL_IDLE, FUEL_AMBER, p);
  base = mix(base, FUEL_HOT, p * p);
  base = mix(base, VOID_STEAM, v * 0.35);
  return rgbString(base);
}

const ROD_COLORS: Record<string, RGB> = {
  RR: hexToRgb('#f59e0b'), // amber — manual control
  AR: hexToRgb('#22d3ee'), // cyan — automatic regulation
  USP: hexToRgb('#a78bfa'), // violet — short bottom-entry
  AZ: hexToRgb('#ef4444'), // red — emergency protection / scram
};

function rodRgb(type: string): RGB {
  return ROD_COLORS[type.toUpperCase()] ?? hexToRgb('#e4e4e7');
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
// Cell model
// ---------------------------------------------------------------------------

function buildCells(
  rodData: Record<string, RodInfo> | undefined,
  channelData: Record<string, ChannelInfo> | undefined,
): RBMKCoreCell[] {
  const rodMap = rodData ?? buildDefaultRods();
  const cells: RBMKCoreCell[] = [];
  const CENTER = 14; // center of 29×29 grid (0-indexed)
  const MAX_RADIUS = 14; // normalized radius 1.0 corresponds to distance 14
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      // Circular radius mask: cells outside normalized radius 1.0 are
      // rendered as inactive (dimmed) rather than active core channels.
      const dr = row - CENTER;
      const dc = col - CENTER;
      const dist = Math.sqrt(dr * dr + dc * dc);
      const isActive = dist <= MAX_RADIUS;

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
        isActive,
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
    (event: ReactMouseEvent<SVGPolygonElement>, cell: RBMKCoreCell) => {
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
    <div ref={wrapperRef} className="relative w-full h-full" data-testid="rbmk-core">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        className="w-full h-full max-h-full aspect-square mx-auto"
        role="img"
        aria-label="RBMK-1000 reactor core mimic map, 29 by 29 channels"
        data-testid="rbmk-core-svg"
      >
        {/* core background */}
        <rect x={0} y={0} width={VIEW} height={VIEW} fill={rgbString(CORE_BG)} />

        {/* row/column crosshairs for the hovered cell */}
        {hoveredCell && (
          <g className="rbmk-crosshairs" aria-hidden="true">
            <rect
              className="rbmk-crosshair-row"
              data-crosshair="row"
              x={0}
              y={hoveredCell.row * CELL}
              width={VIEW}
              height={CELL}
              fill="#e4e4e7"
              fillOpacity={0.06}
              pointerEvents="none"
            />
            <rect
              className="rbmk-crosshair-col"
              data-crosshair="col"
              x={hoveredCell.col * CELL}
              y={0}
              width={CELL}
              height={VIEW}
              fill="#e4e4e7"
              fillOpacity={0.06}
              pointerEvents="none"
            />
            <line
              className="rbmk-crosshair-line rbmk-crosshair-line-col"
              x1={crossX}
              y1={0}
              x2={crossX}
              y2={VIEW}
              stroke="#f8fafc"
              strokeWidth={0.5}
              strokeDasharray="2 2"
              pointerEvents="none"
            />
            <line
              className="rbmk-crosshair-line rbmk-crosshair-line-row"
              x1={0}
              y1={crossY}
              x2={VIEW}
              y2={crossY}
              stroke="#f8fafc"
              strokeWidth={0.5}
              strokeDasharray="2 2"
              pointerEvents="none"
            />
          </g>
        )}

        {/* 29×29 unique-keyed stepped-octagonal cells */}
        {cells.map((cell) => {
          const key = cellKey(cell.row, cell.col);
          const points = steppedOctagonPoints(cell.row, cell.col);
          const isHovered = hoveredKey === key;
          const inRow = hoveredCell?.row === cell.row;
          const inCol = hoveredCell?.col === cell.col;
          const insertionPct = clampPct(cell.insertion);

          const rod = cell.isRod;
          const isActive = cell.isActive;
          // Compute base fill as RGB array
          let baseFillRGB: RGB;
          if (rod) {
            const rgb = rodRgb(cell.type);
            baseFillRGB = mix(rgb, CORE_BG, isActive ? 0.45 : 0.15);
          } else {
            baseFillRGB = parseRgbColor(fuelFill(cell.void, cell.power));
          }
          // Inactive cells (outside circular core) are dimmed via opacity but
          // still show power/void-based color so tests and visual feedback work.
          const fillRGB = isActive ? baseFillRGB : mix(baseFillRGB, CORE_BG, 0.6);
          const fill = rgbString(fillRGB);
          const stroke = rod
            ? rgbString(rodRgb(cell.type))
            : isActive
              ? '#27272a'
              : '#18181b';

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
            <polygon
              key={key}
              data-key={key}
              data-row={cell.row}
              data-col={cell.col}
              data-type={cell.type}
              data-insertion={insertionPct}
              data-rod={rod ? 'true' : 'false'}
              data-testid="rbmk-cell"
              className={className}
              points={points}
              fill={fill}
              stroke={isHovered ? '#f8fafc' : stroke}
              strokeWidth={isHovered ? 1.2 : 0.5}
              vectorEffect="non-scaling-stroke"
              style={style}
              role="gridcell"
              aria-label={`${key} ${cell.type}${rod ? ` insertion ${formatPct(insertionPct)}` : ''}`}
              onMouseEnter={(event) => handleEnter(event, cell)}
              onMouseLeave={handleLeave}
            >
              <title>{`R${cell.row} C${cell.col} · ${cell.type}`}</title>
            </polygon>,
          ];

          // Control-rod cells: visible insertion-depth bar (bottom fill level).
          if (rod) {
            const s = CELL_INNER;
            const x0 = cell.col * CELL + CELL_GAP;
            const y0 = cell.row * CELL + CELL_GAP;
            const barX = x0 + s * 0.15;
            const barW = s * 0.7;
            const barH = Math.max(1, s * 0.16);
            const barY = y0 + s - barH - 0.5;
            const fillW = (barW * insertionPct) / 100;
            const barColor = rgbString(rodRgb(cell.type));
            nodes.push(
              <rect
                key={`${key}::insertion-track`}
                className="rbmk-insertion-track"
                x={round4(barX)}
                y={round4(barY)}
                width={round4(barW)}
                height={round4(barH)}
                fill="#18181b"
                stroke="#3f3f46"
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
                x={round4(barX)}
                y={round4(barY)}
                width={round4(fillW)}
                height={round4(barH)}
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
          className="rbmk-tooltip pointer-events-none absolute z-50 min-w-[150px] rounded-md border border-zinc-700 bg-zinc-950/95 px-2.5 py-2 text-[10px] leading-tight text-zinc-100 shadow-lg tabular-nums"
          style={{
            left: hovered.left,
            top: hovered.top,
            fontVariantNumeric: 'tabular-nums',
            pointerEvents: 'none',
          }}
          role="tooltip"
          data-testid="rbmk-tooltip"
        >
          <div className="mb-1 font-semibold uppercase tracking-wide text-zinc-400">
            RBMK-1000 · {hoveredCell.isRod ? 'Control Rod' : 'Fuel Channel'}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 tabular-nums">
            <dt className="text-zinc-400">Coordinate</dt>
            <dd className="tabular-nums text-zinc-100" data-testid="tooltip-coordinate">
              R{hoveredCell.row} C{hoveredCell.col} · {cellKey(hoveredCell.row, hoveredCell.col)}
            </dd>

            <dt className="text-zinc-400">Channel/Rod Type</dt>
            <dd className="tabular-nums text-zinc-100" data-testid="tooltip-type">
              {hoveredCell.type}
            </dd>

            <dt className="text-zinc-400">Insertion %</dt>
            <dd className="tabular-nums text-zinc-100" data-testid="tooltip-insertion">
              {formatPct(hoveredCell.insertion)}
            </dd>

            <dt className="text-zinc-400">Local MW</dt>
            <dd className="tabular-nums text-zinc-100" data-testid="tooltip-power">
              {formatNumber(hoveredCell.power)}
            </dd>

            <dt className="text-zinc-400">Void %</dt>
            <dd className="tabular-nums text-zinc-100" data-testid="tooltip-void">
              {formatPct(hoveredCell.void)}
            </dd>
          </dl>
        </div>
      )}
    </div>
  );
}

export default RBMKCore;
