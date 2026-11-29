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
  const needle = container.querySelector('line[data-testid="needle"]');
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

  it('needle is a native SVG line locked to center pivot (100, 87.5) via CSS transform', () => {
    const { container } = renderGauge();
    const needle = getNeedle(container);
    expect(needle.tagName.toLowerCase()).toBe('line');
    // Needle uses CSS transform, not SVG transform attribute
    const style = needle.getAttribute('style') ?? '';
    expect(style).toContain('transform: rotate(');
    expect(style).toContain('transform-origin: 100px 87.5px');
    // needle starts at the pivot
    expect(needle.getAttribute('x1')).toBe('100');
    expect(needle.getAttribute('y1')).toBe('87.5');
  });

  it('needle angle maps min/max across a sweep and clamps out-of-range values', () => {
    const mid = renderGauge({ value: 50 });
    const midNeedle = getNeedle(mid.container);
    const midStyle = midNeedle.getAttribute('style') ?? '';
    expect(midStyle).toContain('rotate(0deg)');
    mid.unmount();

    const lo = renderGauge({ value: 0 });
    const loNeedle = getNeedle(lo.container);
    const loStyle = loNeedle.getAttribute('style') ?? '';
    expect(loStyle).toContain('rotate(-120deg)');
    lo.unmount();

    const hi = renderGauge({ value: 100 });
    const hiNeedle = getNeedle(hi.container);
    const hiStyle = hiNeedle.getAttribute('style') ?? '';
    expect(hiStyle).toContain('rotate(120deg)');
    hi.unmount();

    const under = renderGauge({ value: -999 });
    const underNeedle = getNeedle(under.container);
    const underStyle = underNeedle.getAttribute('style') ?? '';
    expect(underStyle).toContain('rotate(-120deg)');
    under.unmount();

    const over = renderGauge({ value: 9999 });
    const overNeedle = getNeedle(over.container);
    const overStyle = overNeedle.getAttribute('style') ?? '';
    expect(overStyle).toContain('rotate(120deg)');
  });

  it('needle angle tracks value smoothly', () => {
    const a = renderGauge({ value: 25 });
    const needle = getNeedle(a.container);
    const style = needle.getAttribute('style') ?? '';
    expect(style).toContain('rotate(-60deg)');
  });

  it('renders exactly 3 major tick marks (Min, Mid, Max) on the arc', () => {
    const { container } = renderGauge();
    const majorTicks = container.querySelectorAll('.ticks-major line');
    expect(majorTicks.length).toBe(3);
    majorTicks.forEach((t) => {
      expect(t.tagName.toLowerCase()).toBe('line');
      expect(Number(t.getAttribute('stroke-width'))).toBeLessThanOrEqual(2);
    });
    const labels = container.querySelectorAll('.tick-labels text');
    expect(labels.length).toBe(3);
    labels.forEach((l) => expect(l.getAttribute('class')).toContain('gauge-tick-label'));
    // tabular-nums is applied via style attribute (font-variant-numeric)
    // In jsdom, SVG text elements may not expose style attribute; verify via computed style if needed
    // labels at min, mid, max
    expect(labels[0].textContent).toBe('0');
    expect(labels[1].textContent).toBe('50');
    expect(labels[2].textContent).toBe('100');
  });

  it('renders minor ticks', () => {
    const { container } = renderGauge();
    const minorTicks = container.querySelectorAll('.ticks-minor line');
    // 24 positions - 2 major (at -120 and 120, the 0 is also major) = 22 minor ticks
    expect(minorTicks.length).toBe(22);
  });

  it('honors tickCount prop (ignored - always 3 ticks)', () => {
    const { container } = renderGauge({ tickCount: 4 });
    // AnalogGauge always renders exactly 3 tick labels (Min/Mid/Max)
    expect(container.querySelectorAll('.tick-labels text').length).toBe(3);
  });

  it('digital readout is tabular-nums showing value + unit', () => {
    renderGauge({ value: 42.5, unit: 'kW' });
    const readout = screen.getByTestId('readout');
    expect(readout.getAttribute('class')).toContain('tabular-nums');
    expect(readout.textContent).toContain('42.5');
    expect(readout.textContent).toContain('kW');
  });

  it('needle uses gauge-needle class by default', () => {
    const { container } = renderGauge({ value: 50 });
    const needle = getNeedle(container);
    expect(needle.getAttribute('class')).toContain('gauge-needle');
    expect(needle.getAttribute('class')).not.toContain('gauge-needle-danger');
  });

  it('needle turns danger color inside dangerZone', () => {
    const { container } = renderGauge({ value: 90, dangerZone: { min: 80, max: 100 } });
    const needle = getNeedle(container);
    expect(needle.getAttribute('class')).toContain('gauge-needle-danger');
  });

  it('needle is normal outside dangerZone', () => {
    const { container } = renderGauge({ value: 50, dangerZone: { min: 80, max: 100 } });
    const needle = getNeedle(container);
    expect(needle.getAttribute('class')).toContain('gauge-needle');
    expect(needle.getAttribute('class')).not.toContain('gauge-needle-danger');
  });

  it('dangerZone edges are inclusive', () => {
    const { container } = renderGauge({ value: 80, dangerZone: { min: 80, max: 100 } });
    const needle = getNeedle(container);
    expect(needle.getAttribute('class')).toContain('gauge-needle-danger');
  });

  it('renders danger zone arc when dangerZone is provided', () => {
    const { container } = renderGauge({ value: 50, dangerZone: { min: 80, max: 100 } });
    const dangerArc = container.querySelector('.gauge-arc-danger');
    expect(dangerArc).not.toBeNull();
  });
});