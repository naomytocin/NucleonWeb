import "@testing-library/jest-dom/vitest";

import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import type { ComponentProps } from 'react';
import AnalogGauge from './AnalogGauge';

const baseProps = {
  label: 'Coolant Temp',
  value: 50,
  min: 0,
  max: 100,
  unit: '°C',
};

function renderGauge(props: Partial<ComponentProps<typeof AnalogGauge>> = {}) {
  return render(<AnalogGauge {...baseProps} {...props} />);
}

function getNeedle(container: HTMLElement): SVGLineElement {
  const needle = container.querySelector('line.needle');
  expect(needle).not.toBeNull();
  return needle as SVGLineElement;
}

describe('AnalogGauge', () => {
  it('renders a crisp SVG dial inside viewBox="0 0 200 175", responsive w-full h-full', () => {
    const { container } = renderGauge();
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute('viewBox')).toBe('0 0 200 175');
    expect(svg!.getAttribute('class')).toContain('w-full');
    expect(svg!.getAttribute('class')).toContain('h-full');
  });

  it('renders the label', () => {
    renderGauge();
    expect(screen.getByText('Coolant Temp')).toBeInTheDocument();
  });

  it('needle is a native SVG line locked to center pivot (100, 87.5) via transform rotate', () => {
    const { container } = renderGauge();
    const needle = getNeedle(container);
    expect(needle.tagName.toLowerCase()).toBe('line');
    const transform = needle.getAttribute('transform') ?? '';
    expect(transform).toMatch(/^rotate\(-?[\d.]+ 100 87.5\)$/);
    // needle starts at the pivot
    expect(needle.getAttribute('x1')).toBe('100');
    expect(needle.getAttribute('y1')).toBe('87.5');
  });

  it('needle angle maps min/max across a sweep and clamps out-of-range values', () => {
    const mid = renderGauge({ value: 50 });
    expect(getNeedle(mid.container).getAttribute('transform')).toBe('rotate(0 100 87.5)');
    mid.unmount();

    const lo = renderGauge({ value: 0 });
    expect(getNeedle(lo.container).getAttribute('transform')).toBe('rotate(-120 100 87.5)');
    lo.unmount();

    const hi = renderGauge({ value: 100 });
    expect(getNeedle(hi.container).getAttribute('transform')).toBe('rotate(120 100 87.5)');
    hi.unmount();

    const under = renderGauge({ value: -999 });
    expect(getNeedle(under.container).getAttribute('transform')).toBe('rotate(-120 100 87.5)');
    under.unmount();

    const over = renderGauge({ value: 9999 });
    expect(getNeedle(over.container).getAttribute('transform')).toBe('rotate(120 100 87.5)');
  });

  it('needle angle tracks value smoothly', () => {
    const a = renderGauge({ value: 25 });
    expect(getNeedle(a.container).getAttribute('transform')).toBe('rotate(-60 100 87.5)');
  });

  it('renders exactly 3 tick marks (Min, Mid, Max) outside the arc', () => {
    const { container } = renderGauge();
    const ticks = container.querySelectorAll('.tick');
    expect(ticks.length).toBe(3);
    ticks.forEach((t) => {
      expect(t.tagName.toLowerCase()).toBe('line');
      expect(Number(t.getAttribute('stroke-width'))).toBeLessThanOrEqual(1);
    });
    const labels = container.querySelectorAll('.tick-label');
    expect(labels.length).toBe(3);
    labels.forEach((l) => expect(l.getAttribute('class')).toContain('tabular-nums'));
    // labels at min, mid, max
    expect(labels[0].textContent).toBe('0');
    expect(labels[1].textContent).toBe('50');
    expect(labels[2].textContent).toBe('100');
  });

  it('honors tickCount prop (ignored - always 3 ticks)', () => {
    const { container } = renderGauge({ tickCount: 4 });
    // AnalogGauge always renders exactly 3 tick labels (Min/Mid/Max)
    expect(container.querySelectorAll('.tick').length).toBe(3);
    expect(container.querySelectorAll('.tick-label').length).toBe(3);
  });

  it('digital readout is tabular-nums showing value + unit', () => {
    renderGauge({ value: 42.5, unit: 'kW' });
    const readout = screen.getByTestId('readout');
    expect(readout.getAttribute('class')).toContain('tabular-nums');
    expect(readout.textContent).toContain('42.5');
    expect(readout.textContent).toContain('kW');
  });

  it('needle is neutral by default', () => {
    const { container } = renderGauge({ value: 50 });
    const needle = getNeedle(container);
    expect(needle.getAttribute('data-danger')).toBe('false');
    expect(needle.classList.contains('gauge-needle')).toBe(true);
    expect(needle.classList.contains('gauge-needle--danger')).toBe(false);
  });

  it('needle turns danger-colored inside dangerZone', () => {
    const { container } = renderGauge({ value: 90, dangerZone: { min: 80, max: 100 } });
    const needle = getNeedle(container);
    expect(needle.getAttribute('data-danger')).toBe('true');
    expect(needle.classList.contains('gauge-needle--danger')).toBe(true);
  });

  it('needle is neutral outside dangerZone', () => {
    const { container } = renderGauge({ value: 50, dangerZone: { min: 80, max: 100 } });
    expect(getNeedle(container).getAttribute('data-danger')).toBe('false');
  });

  it('dangerZone edges are inclusive', () => {
    const { container } = renderGauge({ value: 80, dangerZone: { min: 80, max: 100 } });
    expect(getNeedle(container).getAttribute('data-danger')).toBe('true');
  });
});
