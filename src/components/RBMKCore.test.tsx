import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import RBMKCore, {
  RBMK_GRID_SIZE,
  cellKey,
  type RBMKCellHoverPayload,
} from './RBMKCore';

const GRID = 29;
/** Active cells inside circular radius (dist <= 13.6 from center 14,14). */
const ACTIVE_CELLS = 577;

function cellsOf(container: HTMLElement): SVGRectElement[] {
  return Array.from(container.querySelectorAll<SVGRectElement>('rect.rbmk-cell'));
}

function isActiveCell(row: number, col: number): boolean {
  const dr = row - 14;
  const dc = col - 14;
  return Math.sqrt(dr * dr + dc * dc) <= 14;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('RBMKCore', () => {
  it('renders a circular core of square channel tiles (~613 cells)', () => {
    const { container } = render(<RBMKCore />);

    const cells = cellsOf(container);
    expect(cells).toHaveLength(ACTIVE_CELLS);
    expect(ACTIVE_CELLS).toBe(577);
    expect(RBMK_GRID_SIZE).toBe(GRID);

    // every cell is a <rect> with rounded corners (rx="1.5")
    for (const cell of cells) {
      expect(cell.tagName.toLowerCase()).toBe('rect');
      expect(cell.getAttribute('rx')).toBe('1.5');
      expect(Number(cell.getAttribute('width') ?? 0)).toBeGreaterThan(0);
      expect(Number(cell.getAttribute('height') ?? 0)).toBeGreaterThan(0);
    }

    // centered, responsive SVG with the exact required sizing
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 320 320');
    const svgClass = svg?.getAttribute('class') ?? '';
    expect(svgClass).toContain('w-full');
    expect(svgClass).toContain('h-full');
  });

  it('has unique keys and zero duplicate coordinates (key=`${row}-${col}`)', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<RBMKCore />);

    const cells = cellsOf(container);
    const keys = cells.map((c) => c.getAttribute('data-key') ?? '');
    const coords = cells.map((c) => `${c.getAttribute('data-row')}-${c.getAttribute('data-col')}`);

    // 613 active cells → 613 unique keys / coordinate pairs
    expect(new Set(keys).size).toBe(ACTIVE_CELLS);
    expect(new Set(coords).size).toBe(ACTIVE_CELLS);

    // key is exactly `${row}-${col}`, matching data-row/data-col
    for (const cell of cells) {
      const row = cell.getAttribute('data-row');
      const col = cell.getAttribute('data-col');
      expect(row).not.toBeNull();
      expect(col).not.toBeNull();
      expect(cell.getAttribute('data-key')).toBe(`${row}-${col}`);
      expect(cell.getAttribute('data-key')).toBe(cellKey(Number(row), Number(col)));
      // row/col cover 0..28 but only active cells are rendered
      expect(Number(row)).toBeGreaterThanOrEqual(0);
      expect(Number(row)).toBeLessThan(GRID);
      expect(Number(col)).toBeGreaterThanOrEqual(0);
      expect(Number(col)).toBeLessThan(GRID);
      // verify cell is inside circular radius
      expect(isActiveCell(Number(row), Number(col))).toBe(true);
    }

    // React must not warn about duplicate keys
    const duplicateKeyWarnings = errorSpy.mock.calls.filter((args) =>
      args.some((a) => typeof a === 'string' && a.includes('same key')),
    );
    expect(duplicateKeyWarnings).toHaveLength(0);
  });

  it('exposes data-row, data-col, data-type and data-insertion on every cell', () => {
    const { container } = render(<RBMKCore />);
    for (const cell of cellsOf(container)) {
      expect(cell.hasAttribute('data-row')).toBe(true);
      expect(cell.hasAttribute('data-col')).toBe(true);
      expect(cell.hasAttribute('data-type')).toBe(true);
      expect(cell.hasAttribute('data-insertion')).toBe(true);
      expect(cell.getAttribute('data-type')).toBeTruthy();
      const insertion = Number(cell.getAttribute('data-insertion'));
      expect(Number.isFinite(insertion)).toBe(true);
      expect(insertion).toBeGreaterThanOrEqual(0);
      expect(insertion).toBeLessThanOrEqual(100);
    }
  });

  it('shows control-rod cells with live insertion depth (RR/AR/USP/AZ)', () => {
    // Use coordinates inside the circular radius
    const { container } = render(
      <RBMKCore
        rodData={{
          '5-6': { insertion: 25, type: 'RR' },
          '7-8': { insertion: 80, type: 'AR' },
          '9-10': { insertion: 100, type: 'USP' },
          '11-12': { insertion: 0, type: 'AZ' },
        }}
      />,
    );

    const expectations: Array<[string, string, number]> = [
      ['5-6', 'RR', 25],
      ['7-8', 'AR', 80],
      ['9-10', 'USP', 100],
      ['11-12', 'AZ', 0],
    ];

    for (const [key, type, insertion] of expectations) {
      const cell = container.querySelector<SVGRectElement>(`rect[data-key="${key}"]`);
      expect(cell).not.toBeNull();
      expect(cell?.getAttribute('data-type')).toBe(type);
      expect(Number(cell?.getAttribute('data-insertion'))).toBe(insertion);

      // visible vertical insertion indicator gauge present
      const gauge = container.querySelector(`.rbmk-insertion[data-insertion="${insertion}"]`);
      expect(gauge).not.toBeNull();
    }
  });

  it('shades fuel channels by void/power intensity', () => {
    // Use coordinates inside the circular radius
    const { container } = render(
      <RBMKCore
        rodData={{}}
        channelData={{
          '10-14': { void: 0, power: 0 },
          '12-14': { void: 0, power: 100 },
          '14-14': { void: 90, power: 100 },
        }}
      />,
    );

    const idle = container.querySelector('rect[data-key="10-14"]')?.getAttribute('fill');
    const hot = container.querySelector('rect[data-key="12-14"]')?.getAttribute('fill');
    const voidHot = container.querySelector('rect[data-key="14-14"]')?.getAttribute('fill');

    expect(idle).toBeTruthy();
    expect(hot).toBeTruthy();
    expect(voidHot).toBeTruthy();
    expect(hot).not.toBe(idle); // power intensity changes fill
    expect(voidHot).not.toBe(hot); // void intensity changes fill
  });

  it('shows a floating tooltip with Coordinate, Channel/Rod Type, Insertion %, Local MW, Void % on hover', () => {
    const onCellHover = vi.fn<(cell: RBMKCellHoverPayload) => void>();
    const { container } = render(
      <RBMKCore
        rodData={{ '14-14': { insertion: 50, type: 'AZ' } }}
        channelData={{ '14-14': { void: 12, power: 3.4 } }}
        onCellHover={onCellHover}
      />,
    );

    // no tooltip before hover
    expect(screen.queryByRole('tooltip')).toBeNull();

    const cell = container.querySelector<SVGRectElement>('rect[data-key="14-14"]');
    expect(cell).not.toBeNull();
    fireEvent.mouseEnter(cell!);

    const tooltip = screen.getByRole('tooltip');
    const text = tooltip.textContent ?? '';

    // required tooltip fields
    expect(text).toContain('Coordinate');
    expect(text).toContain('Channel/Rod Type');
    expect(text).toContain('Insertion %');
    expect(text).toContain('Local MW');
    expect(text).toContain('Void %');

    // values
    expect(text).toContain('R14 C14'); // coordinate
    expect(text).toContain('14-14');
    expect(text).toContain('AZ'); // rod type
    expect(text).toContain('50%'); // insertion %
    expect(text).toContain('12%'); // void %
    expect(text).toContain('3.4'); // local MW

    // numerals use tabular-nums
    expect(tooltip.className).toContain('tabular-nums');

    // floating tooltip: absolute positioned, dark background, pointer-events-none
    expect(tooltip.className).toContain('absolute');
    expect(tooltip.className).toContain('pointer-events-none');
    expect(tooltip.className).toContain('rbmk-tooltip');

    // row/column crosshairs are drawn for the hovered cell
    expect(container.querySelector('.rbmk-crosshair-row')).not.toBeNull();
    expect(container.querySelector('.rbmk-crosshair-col')).not.toBeNull();
    expect(container.querySelector('.rbmk-crosshair-line-row')).not.toBeNull();
    expect(container.querySelector('.rbmk-crosshair-line-col')).not.toBeNull();
    expect(container.querySelectorAll('rect.rbmk-in-row').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('rect.rbmk-in-col').length).toBeGreaterThan(0);

    // onCellHover payload
    expect(onCellHover).toHaveBeenCalledWith({
      row: 14,
      col: 14,
      type: 'AZ',
      insertion: 50,
      void: 12,
      power: 3.4,
    });

    // leaving clears tooltip + reports null
    fireEvent.mouseLeave(cell!);
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(onCellHover).toHaveBeenLastCalledWith(null);
    expect(container.querySelector('.rbmk-crosshair-row')).toBeNull();
  });

  it('renders a symmetric rod lattice (mirror and 90° rotation invariant)', () => {
    const { container } = render(<RBMKCore />);
    const rodCells = Array.from(container.querySelectorAll<SVGRectElement>('rect.rbmk-cell[data-rod="true"]'));
    expect(rodCells.length).toBeGreaterThan(0);

    for (const cell of rodCells) {
      const row = Number(cell.getAttribute('data-row'));
      const col = Number(cell.getAttribute('data-col'));
      const type = cell.getAttribute('data-type');
      const mirrors: Array<[number, number]> = [
        [row, 28 - col],
        [28 - row, col],
        [col, row],
      ];
      for (const [r, c] of mirrors) {
        const twin = container.querySelector<SVGRectElement>(`rect[data-key="${r}-${c}"]`);
        expect(twin, `mirror of ${row}-${col} -> ${r}-${c}`).not.toBeNull();
        expect(twin?.getAttribute('data-rod')).toBe('true');
        expect(twin?.getAttribute('data-type')).toBe(type);
      }
    }
  });

  it('tooltip works for fuel channels too', () => {
    // Use a coordinate inside the circular radius
    const { container } = render(<RBMKCore rodData={{}} channelData={{ '14-14': { void: 5, power: 1.2 } }} />);

    const cell = container.querySelector<SVGRectElement>('rect[data-key="14-14"]');
    fireEvent.mouseEnter(cell!);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toContain('FUEL');
    expect(tooltip.textContent).toContain('R14 C14');
    expect(tooltip.textContent).toContain('5%'); // void
    expect(tooltip.textContent).toContain('1.2'); // MW
  });
});