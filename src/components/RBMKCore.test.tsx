import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import RBMKCore, {
  RBMK_GRID_SIZE,
  cellKey,
  type RBMKCellHoverPayload,
} from './RBMKCore';

const GRID = 29;
const TOTAL_CELLS = GRID * GRID; // 841

function cellsOf(container: HTMLElement): SVGPolygonElement[] {
  return Array.from(container.querySelectorAll<SVGPolygonElement>('polygon.rbmk-cell'));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('RBMKCore', () => {
  it('renders a 29×29 grid of stepped-octagon cells (841 cells)', () => {
    const { container } = render(<RBMKCore />);

    const cells = cellsOf(container);
    expect(cells).toHaveLength(TOTAL_CELLS);
    expect(TOTAL_CELLS).toBe(841);
    expect(RBMK_GRID_SIZE).toBe(GRID);

    // every cell is a <polygon> with non-empty points (stepped octagon)
    for (const cell of cells) {
      expect(cell.tagName.toLowerCase()).toBe('polygon');
      expect(cell.getAttribute('points')).toBeTruthy();
      expect((cell.getAttribute('points') ?? '').trim().length).toBeGreaterThan(0);
    }

    // centered, responsive SVG with the exact required sizing
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 320 320');
    expect(svg?.getAttribute('class')).toBe('w-full h-full max-h-full aspect-square mx-auto');
  });

  it('has unique keys and zero duplicate coordinates (key=`${row}-${col}`)', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<RBMKCore />);

    const cells = cellsOf(container);
    const keys = cells.map((c) => c.getAttribute('data-key') ?? '');
    const coords = cells.map((c) => `${c.getAttribute('data-row')}-${c.getAttribute('data-col')}`);

    // 841 cells → 841 unique keys / coordinate pairs
    expect(new Set(keys).size).toBe(TOTAL_CELLS);
    expect(new Set(coords).size).toBe(TOTAL_CELLS);

    // key is exactly `${row}-${col}`, matching data-row/data-col
    for (const cell of cells) {
      const row = cell.getAttribute('data-row');
      const col = cell.getAttribute('data-col');
      expect(row).not.toBeNull();
      expect(col).not.toBeNull();
      expect(cell.getAttribute('data-key')).toBe(`${row}-${col}`);
      expect(cell.getAttribute('data-key')).toBe(cellKey(Number(row), Number(col)));
      // row/col cover 0..28
      expect(Number(row)).toBeGreaterThanOrEqual(0);
      expect(Number(row)).toBeLessThan(GRID);
      expect(Number(col)).toBeGreaterThanOrEqual(0);
      expect(Number(col)).toBeLessThan(GRID);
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
    const { container } = render(
      <RBMKCore
        rodData={{
          '3-4': { insertion: 25, type: 'RR' },
          '5-6': { insertion: 80, type: 'AR' },
          '7-8': { insertion: 100, type: 'USP' },
          '9-10': { insertion: 0, type: 'AZ' },
        }}
      />,
    );

    const expectations: Array<[string, string, number]> = [
      ['3-4', 'RR', 25],
      ['5-6', 'AR', 80],
      ['7-8', 'USP', 100],
      ['9-10', 'AZ', 0],
    ];

    for (const [key, type, insertion] of expectations) {
      const cell = container.querySelector<SVGPolygonElement>(`polygon[data-key="${key}"]`);
      expect(cell).not.toBeNull();
      expect(cell?.getAttribute('data-type')).toBe(type);
      expect(Number(cell?.getAttribute('data-insertion'))).toBe(insertion);

      // visible insertion indicator bar present
      const bar = container.querySelector(`.rbmk-insertion[data-insertion="${insertion}"]`);
      expect(bar).not.toBeNull();
    }
  });

  it('shades fuel channels by void/power intensity', () => {
    const { container } = render(
      <RBMKCore
        rodData={{}}
        channelData={{
          '0-0': { void: 0, power: 0 },
          '1-1': { void: 0, power: 100 },
          '2-2': { void: 90, power: 100 },
        }}
      />,
    );

    const idle = container.querySelector('polygon[data-key="0-0"]')?.getAttribute('fill');
    const hot = container.querySelector('polygon[data-key="1-1"]')?.getAttribute('fill');
    const voidHot = container.querySelector('polygon[data-key="2-2"]')?.getAttribute('fill');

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

    const cell = container.querySelector<SVGPolygonElement>('polygon[data-key="14-14"]');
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
    expect(tooltip.className).toMatch(/bg-(zinc|slate|black|neutral|gray)/);

    // row/column crosshairs are drawn for the hovered cell
    expect(container.querySelector('.rbmk-crosshair-row')).not.toBeNull();
    expect(container.querySelector('.rbmk-crosshair-col')).not.toBeNull();
    expect(container.querySelector('.rbmk-crosshair-line-row')).not.toBeNull();
    expect(container.querySelector('.rbmk-crosshair-line-col')).not.toBeNull();
    expect(container.querySelectorAll('polygon.rbmk-in-row').length).toBe(GRID);
    expect(container.querySelectorAll('polygon.rbmk-in-col').length).toBe(GRID);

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

  it('tooltip works for fuel channels too', () => {
    const { container } = render(<RBMKCore rodData={{}} channelData={{ '0-0': { void: 5, power: 1.2 } }} />);

    const cell = container.querySelector<SVGPolygonElement>('polygon[data-key="0-0"]');
    fireEvent.mouseEnter(cell!);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toContain('FUEL');
    expect(tooltip.textContent).toContain('R0 C0');
    expect(tooltip.textContent).toContain('5%'); // void
    expect(tooltip.textContent).toContain('1.2'); // MW
  });
});
