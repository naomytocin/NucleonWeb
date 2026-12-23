import { useCallback, useMemo, useRef, useState } from 'react';
import type { CSSProperties, JSX, MouseEvent as ReactMouseEvent } from 'react';

/**
 * RBMKCore — interactive symmetric RBMK-1000 core mimic map.
 *
 * A 29×29 lattice (577 active cells inside the circular core radius) rendered
 * in a centered, responsive `viewBox="0 0 320 320"` SVG. The map is invariant
 * under horizontal, vertical and 90° rotations: the circular mask is centered
 * on row/col 14 and the 69 control rods sit on a spacing-3 lattice that
 * mirrors about the centre, with rod types assigned only from (|dr|, |dc|).
 *
 * Control-rod cells (RR/AR/USP/AZ) draw a vertical insertion gauge in the
 * group color. Fuel channels shade by local power (MW) and coolant void %.
 * Hovering any cell draws row/column crosshairs and a floating tooltip.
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
const CENTER = 14; // centre of the 29×29 grid (0-indexed)
const MAX_RADIUS = 13.6;
/** Pitch between cell origins. */
const CELL = VIEW / GRID;
/** Inner padding inside each cell. */
const CELL_GAP = CELL * 0.09;
/** Drawable inner width of a cell. */
const CELL_INNER = CELL - 2 * CELL_GAP;
/** Rounded corner radius for square channel tiles. */
const CELL_RX = 1.5;
/** Local power (MW) that maps to a fully saturated hot channel tile. */
const FUEL_POWER_FULL_SCALE_MW = 6;

function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e4) / 1e4;
}

/** `key=`${row}-${col}`` — unique coordinate key. */
export function cellKey(row: number, col: number): string {
  return `${row}-${col}`;
}

/** Square cell rectangle bounds for cell (row, col). */
export function cellRect(row: number, col: number): { x: number; y: number; w: number; h: number } {
  const x = round4(col * CELL + CELL_GAP);
  const y = round4(row * CELL + CELL_GAP);
  const s = round4(CELL_INNER);
  return { x, y, w: s, h: s };
}

/** True when (row, col) lies inside the circular core mask. */
function insideCore(row: number, col: number): boolean {
  const dr = row - CENTER;
  const dc = col - CENTER;
  return Math.sqrt(dr * dr + dc * dc) <= MAX_RADIUS;
}

// ---------------------------------------------------------------------------
// Numbers / colors
// ---------------------------------------------------------------------------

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

/**
 * Fuel-cell fill: thermal ramp by local power (idle → warm → hot), tinted by
 * coolant void (steam). Colors resolve from the active theme's CSS tokens.
 */
export function fuelFill(voidPct: number, powerPct: number): string {
  const v = clampPct(voidPct);
  const p = clampPct(powerPct);
  const base =
    p <= 50
      ? `color-mix(in srgb, var(--core-warm) ${round4(p * 2)}%, var(--core-idle))`
      : `color-mix(in srgb, var(--core-hot) ${round4((p - 50) * 2)}%, var(--core-warm))`;
  if (v <= 0) return base;
  return `color-mix(in srgb, var(--steam) ${round4(v * 0.35)}%, ${base})`;
}

const ROD_COLOR_VARS: Record<string, string> = {
  RR: 'var(--rod-rr)',
  AR: 'var(--rod-ar)',
  USP: 'var(--rod-usp)',
  AZ: 'var(--rod-az)',
};

function rodColor(type: string): string {
  return ROD_COLOR_VARS[type.toUpperCase()] ?? 'var(--fg-muted)';
}

// ---------------------------------------------------------------------------
// Default rod layout — symmetric control-rod lattice.
// ---------------------------------------------------------------------------

export interface RodPosition {
  row: number;
  col: number;
  type: RodType;
}

/**
 * Rod type from mirror-invariant offsets: depends only on (|dr|, |dc|), so a
 * rod at (14+dr, 14+dc) has the same type as every mirrored twin.
 */
function rodTypeForOffset(absDr: number, absDc: number): RodType {
  const lo = Math.min(absDr, absDc);
  const hi = Math.max(absDr, absDc);
  if (hi <= 3) return 'AR'; // central regulation cluster
  if (absDr === absDc) return 'AZ'; // emergency bank on the diagonals
  if (lo === 0) return 'RR'; // manual bank on the axes
  if (hi <= 6) return 'RR';
  if (hi >= 12 && lo === 6) return 'AZ';
  return 'USP'; // short bottom-entry absorbers
}

function buildRodPositions(): RodPosition[] {
  const out: RodPosition[] = [];
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      const dr = row - CENTER;
      const dc = col - CENTER;
      if (dr % 3 !== 0 || dc % 3 !== 0) continue;
      if (!insideCore(row, col)) continue;
      out.push({ row, col, type: rodTypeForOffset(Math.abs(dr), Math.abs(dc)) });
    }
  }
  return out;
}

/** 69 symmetric rod positions (rows/cols 2,5,…,26 inside the core circle). */
export const DEFAULT_ROD_POSITIONS: readonly RodPosition[] = buildRodPositions();

/** Default rod map keyed by `${row}-${col}` (all rods withdrawn). */
export function defaultRodData(): Record<string, RodInfo> {
  const rods: Record<string, RodInfo> = {};
  for (const position of DEFAULT_ROD_POSITIONS) {
    rods[cellKey(position.row, position.col)] = { insertion: 0, type: position.type };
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
  const rodMap = rodData ?? defaultRodData();
  const cells: RBMKCoreCell[] = [];
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      if (!insideCore(row, col)) continue;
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

const TOOLTIP_WIDTH = 190;
const TOOLTIP_HEIGHT = 126;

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
        const relRight = tr.right - wr.left;
        const relTop = tr.top - wr.top;
        left =
          relRight + 8 + TOOLTIP_WIDTH > wr.width
            ? Math.max(4, tr.left - wr.left - TOOLTIP_WIDTH - 8)
            : relRight + 8;
        top = Math.min(Math.max(4, relTop - 6), Math.max(4, wr.height - TOOLTIP_HEIGHT));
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
    <div ref={wrapperRef} className="relative w-full h-full min-h-0" data-testid="rbmk-core">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        preserveAspectRatio="xMidYMid meet"
        className="block w-full h-full"
        role="img"
        aria-label="RBMK-1000 reactor core mimic map, 29 by 29 lattice with 577 channels"
        data-testid="rbmk-core-svg"
      >
        {/* core background — fills the square viewBox; the letterboxed well matches it */}
        <rect x={0} y={0} width={VIEW} height={VIEW} fill="var(--well)" />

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
              pointerEvents="none"
            />
            <rect
              className="rbmk-crosshair-col"
              data-crosshair="col"
              x={hoveredCell.col * CELL}
              y={0}
              width={CELL}
              height={VIEW}
              pointerEvents="none"
            />
            <line
              className="rbmk-crosshair-line rbmk-crosshair-line-col"
              x1={crossX}
              y1={0}
              x2={crossX}
              y2={VIEW}
              pointerEvents="none"
            />
            <line
              className="rbmk-crosshair-line rbmk-crosshair-line-row"
              x1={0}
              y1={crossY}
              x2={VIEW}
              y2={crossY}
              pointerEvents="none"
            />
          </g>
        )}

        {/* 577 unique-keyed square channel tiles with rounded corners */}
        {cells.map((cell) => {
          const key = cellKey(cell.row, cell.col);
          const rect = cellRect(cell.row, cell.col);
          const isHovered = hoveredKey === key;
          const inRow = hoveredCell?.row === cell.row;
          const inCol = hoveredCell?.col === cell.col;
          const insertionPct = clampPct(cell.insertion);
          const rod = cell.isRod;
          const colorVar = rod ? rodColor(cell.type) : 'transparent';

          const fill = rod
            ? `color-mix(in srgb, ${colorVar} 28%, var(--well))`
            : fuelFill(cell.void, (cell.power / FUEL_POWER_FULL_SCALE_MW) * 100);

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

          const style = {
            '--rod-color': colorVar,
            '--insertion': String(insertionPct),
            '--void': String(Math.round(clampPct(cell.void))),
            '--power': String(round4(cell.power)),
          } as CSSProperties;

          let insertionGauge: JSX.Element | null = null;
          if (rod) {
            const s = rect.w;
            const gaugeW = round4(s * 0.34);
            const gaugeX = round4(rect.x + (s - gaugeW) * 0.5);
            const gaugeY = round4(rect.y + s * 0.12);
            const gaugeH = round4(s * 0.76);
            const fillH = round4((gaugeH * insertionPct) / 100);
            const fillY = round4(gaugeY + gaugeH - fillH);
            insertionGauge = (
              <>
                <rect
                  className="rbmk-insertion-track"
                  x={gaugeX}
                  y={gaugeY}
                  width={gaugeW}
                  height={gaugeH}
                  rx={round4(gaugeW * 0.25)}
                  pointerEvents="none"
                  aria-hidden="true"
                />
                <rect
                  className="rbmk-insertion"
                  data-insertion={insertionPct}
                  x={gaugeX}
                  y={fillY}
                  width={gaugeW}
                  height={Math.max(0, fillH)}
                  rx={round4(gaugeW * 0.25)}
                  pointerEvents="none"
                  aria-hidden="true"
                />
              </>
            );
          }

          return (
            <g key={key} style={style}>
              <rect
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
                role="gridcell"
                aria-label={`${key} ${cell.type}${rod ? ` insertion ${formatPct(insertionPct)}` : ''}`}
                onMouseEnter={(event) => handleEnter(event, cell)}
                onMouseLeave={handleLeave}
              >
                <title>{`R${cell.row} C${cell.col} · ${cell.type}`}</title>
              </rect>
              {insertionGauge}
            </g>
          );
        })}
      </svg>

      {/* Floating tooltip: absolute, pointer-events-none, tabular-nums. */}
      {hoveredCell && hovered && (
        <div
          className="rbmk-tooltip absolute pointer-events-none tabular-nums"
          style={{
            left: hovered.left,
            top: hovered.top,
            fontVariantNumeric: 'tabular-nums',
            pointerEvents: 'none',
          }}
          role="tooltip"
          data-testid="rbmk-tooltip"
        >
          <div className="mb-1 font-semibold uppercase tracking-wide text-[var(--fg-muted)]">
            RBMK-1000 · {hoveredCell.isRod ? 'Control Rod' : 'Fuel Channel'}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 tabular-nums">
            <dt className="text-[var(--muted)]">Coordinate</dt>
            <dd className="tabular-nums text-[var(--fg-strong)]" data-testid="tooltip-coordinate">
              R{hoveredCell.row} C{hoveredCell.col} · {cellKey(hoveredCell.row, hoveredCell.col)}
            </dd>

            <dt className="text-[var(--muted)]">Channel/Rod Type</dt>
            <dd className="tabular-nums text-[var(--fg-strong)]" data-testid="tooltip-type">
              {hoveredCell.type}
            </dd>

            <dt className="text-[var(--muted)]">Insertion %</dt>
            <dd className="tabular-nums text-[var(--fg-strong)]" data-testid="tooltip-insertion">
              {formatPct(hoveredCell.insertion)}
            </dd>

            <dt className="text-[var(--muted)]">Local MW</dt>
            <dd className="tabular-nums text-[var(--fg-strong)]" data-testid="tooltip-power">
              {formatNumber(hoveredCell.power)}
            </dd>

            <dt className="text-[var(--muted)]">Void %</dt>
            <dd className="tabular-nums text-[var(--fg-strong)]" data-testid="tooltip-void">
              {formatPct(hoveredCell.void)}
            </dd>
          </dl>
        </div>
      )}
    </div>
  );
}

export default RBMKCore;
