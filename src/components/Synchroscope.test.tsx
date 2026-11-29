import "@testing-library/jest-dom/vitest";

import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import Synchroscope from './Synchroscope';

function getNeedle(container: HTMLElement): SVGLineElement {
  const needle = container.querySelector('line[data-testid="needle"]');
  expect(needle).not.toBeNull();
  return needle as SVGLineElement;
}

describe('Synchroscope', () => {
  it('renders a circular SVG dial, responsive w-full h-full', () => {
    const { container } = render(<Synchroscope phaseDegrees={0} />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute('viewBox')).toBe('0 0 200 175');
    expect(svg!.getAttribute('class')).toContain('w-full');
    expect(svg!.getAttribute('class')).toContain('h-full');
    const circle = container.querySelector('circle');
    expect(circle).not.toBeNull();
    expect(circle!.getAttribute('cx')).toBe('100');
    expect(circle!.getAttribute('cy')).toBe('87.5');
  });

  it('has a single needle: native SVG line locked to center pivot (100, 87.5)', () => {
    const { container } = render(<Synchroscope phaseDegrees={45} />);
    const needle = getNeedle(container);
    expect(needle.tagName.toLowerCase()).toBe('line');
    expect(needle.getAttribute('x1')).toBe('100');
    expect(needle.getAttribute('y1')).toBe('87.5');
    // Needle uses CSS transform, not SVG transform attribute
    const style = needle.getAttribute('style') ?? '';
    expect(style).toContain('transform: rotate(');
    expect(style).toContain('transform-origin: 100px 87.5px');
  });

  it('needle angle equals phase difference; 0° = in sync', () => {
    const sync = render(<Synchroscope phaseDegrees={0} />);
    const syncNeedle = getNeedle(sync.container);
    const syncStyle = syncNeedle.getAttribute('style') ?? '';
    expect(syncStyle).toContain('rotate(0deg)');
    sync.unmount();

    const pos = render(<Synchroscope phaseDegrees={45} />);
    const posNeedle = getNeedle(pos.container);
    const posStyle = posNeedle.getAttribute('style') ?? '';
    expect(posStyle).toContain('rotate(45deg)');
    pos.unmount();

    const neg = render(<Synchroscope phaseDegrees={-90} />);
    const negNeedle = getNeedle(neg.container);
    const negStyle = negNeedle.getAttribute('style') ?? '';
    expect(negStyle).toContain('rotate(-90deg)');
  });

  it('has a green zone at 0° and red zones at the edges', () => {
    const { container } = render(<Synchroscope phaseDegrees={0} />);
    expect(container.querySelector('.synchro-zone-green')).not.toBeNull();
    expect(container.querySelectorAll('.synchro-zone-red').length).toBeGreaterThanOrEqual(1);
  });

  it('tabular-nums digital readout of phase degrees', () => {
    render(<Synchroscope phaseDegrees={30} />);
    const readout = screen.getByTestId('readout');
    // Readout uses font-variant-numeric: tabular-nums via CSS class
    expect(readout.getAttribute('class')).toContain('synchro-readout');
    expect(readout.textContent).toContain('30');
    expect(readout.textContent).toContain('°');
  });

  it('renders optional generatorName', () => {
    render(<Synchroscope phaseDegrees={0} generatorName="Turbine 1" />);
    expect(screen.getByText('Turbine 1')).toBeInTheDocument();
  });

  it('works without generatorName', () => {
    const { container } = render(<Synchroscope phaseDegrees={10} />);
    // No generator name badge rendered
    const nameBadge = container.querySelector('div:first-child');
    // The component renders differently when no generatorName - just the SVG
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('renders 0° sync marker at top', () => {
    const { container } = render(<Synchroscope phaseDegrees={0} />);
    const marker = container.querySelector('.synchro-marker');
    expect(marker).not.toBeNull();
  });

  it('renders tick marks', () => {
    const { container } = render(<Synchroscope phaseDegrees={0} />);
    const ticks = container.querySelectorAll('g[aria-hidden="true"] line');
    expect(ticks.length).toBeGreaterThan(0);
  });
});