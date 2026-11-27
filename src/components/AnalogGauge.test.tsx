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
  it('renders a crisp SVG dial inside viewBox="0 0 140 140", responsive w-full h-full', () => {
    const { container } = renderGauge();
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute('viewBox')).toBe('0 0 140 140');
    expect(svg!.getAttribute('class')).toContain('w-full');
    expect(svg!.getAttribute('class')).toContain('h-full');
  });

  it('renders the label', () => {
    renderGauge();
    expect(screen.getByText('Coolant Temp')).toBeInTheDocument();
  });

  it('needle is a native SVG line locked to center pivot (70, 70) via transform rotate', () => {
    const { container } = renderGauge();
    const needle = getNeedle(container);
    expect(needle.tagName.toLowerCase()).toBe('line');
    const transform = needle.getAttribute('transform') ?? '';
    expect(transform).toMatch(/^rotate\(-?[\d.]+ 70 70\)$/);
    // needle starts at the pivot
    expect(needle.getAttribute('x1')).toBe('70');
    expect(needle.getAttribute('y1')).toBe('70');
  });

  it('needle angle maps min/max across a sweep and clamps out-of-range values', () => {
    const mid = renderGauge({ value: 50 });
    expect(getNeedle(mid.container).getAttribute('transform')).toBe('rotate(0 70 70)');
    mid.unmount();

    const lo = renderGauge({ value: 0 });
    expect(getNeedle(lo.container).getAttribute('transform')).toBe('rotate(-135 70 70)');
    lo.unmount();

    const hi = renderGauge({ value: 100 });
    expect(getNeedle(hi.container).getAttribute('transform')).toBe('rotate(135 70 70)');
    hi.unmount();

    const under = renderGauge({ value: -999 });
    expect(getNeedle(under.container).getAttribute('transform')).toBe('rotate(-135 70 70)');
    under.unmount();

    const over = renderGauge({ value: 9999 });
    expect(getNeedle(over.container).getAttribute('transform')).toBe('rotate(135 70 70)');
  });

  it('needle angle tracks value smoothly', () => {
    const a = renderGauge({ value: 25 });
    expect(getNeedle(a.container).getAttribute('transform')).toBe('rotate(-67.5 70 70)');
  });

  it('renders hairline tick marks at regular intervals with tabular-nums numeric labels', () => {
    const { container } = renderGauge();
    const ticks = container.querySelectorAll('.tick');
    expect(ticks.length).toBe(10); // default tickCount
    ticks.forEach((t) => {
      expect(t.tagName.toLowerCase()).toBe('line');
      expect(Number(t.getAttribute('stroke-width'))).toBeLessThanOrEqual(1);
    });
    const labels = container.querySelectorAll('.tick-label');
    expect(labels.length).toBe(10);
    labels.forEach((l) => expect(l.getAttribute('class')).toContain('tabular-nums'));
    // numeric labels from min to max
    expect(labels[0].textContent).toBe('0');
    expect(labels[labels.length - 1].textContent).toBe('100');
  });

  it('honors tickCount', () => {
    const { container } = renderGauge({ tickCount: 4 });
    expect(container.querySelectorAll('.tick').length).toBe(4);
    expect(container.querySelectorAll('.tick-label').length).toBe(4);
  });

  it('digital readout is tabular-nums showing value + unit', () => {
    renderGauge({ value: 42.5, unit: 'kW' });
    const readout = screen.getByTestId('readout');
    expect(readout.getAttribute('class')).toContain('tabular-nums');
    expect(readout.textContent).toContain('42.5');
    expect(readout.textContent).toContain('kW');
  });

  it('needle is zinc-400 by default', () => {
    const { container } = renderGauge({ value: 50 });
    const needle = getNeedle(container);
    expect(needle.getAttribute('class')).toContain('stroke-zinc-400');
    expect(needle.getAttribute('class')).not.toContain('stroke-red-500');
  });

  it('needle turns red-500 inside dangerZone', () => {
    const { container } = renderGauge({ value: 90, dangerZone: { min: 80, max: 100 } });
    const needle = getNeedle(container);
    expect(needle.getAttribute('class')).toContain('stroke-red-500');
    expect(needle.getAttribute('class')).not.toContain('stroke-zinc-400');
  });

  it('needle is zinc-400 outside dangerZone', () => {
    const { container } = renderGauge({ value: 50, dangerZone: { min: 80, max: 100 } });
    expect(getNeedle(container).getAttribute('class')).toContain('stroke-zinc-400');
  });

  it('dangerZone edges are inclusive', () => {
    const { container } = renderGauge({ value: 80, dangerZone: { min: 80, max: 100 } });
    expect(getNeedle(container).getAttribute('class')).toContain('stroke-red-500');
  });
});
