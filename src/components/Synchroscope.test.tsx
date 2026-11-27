import "@testing-library/jest-dom/vitest";

import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import Synchroscope from './Synchroscope';

function getNeedle(container: HTMLElement): SVGLineElement {
  const needle = container.querySelector('line.needle');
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
    const lines = container.querySelectorAll('line');
    expect(lines.length).toBe(1); // the needle is the only line
    const needle = getNeedle(container);
    expect(needle.tagName.toLowerCase()).toBe('line');
    expect(needle.getAttribute('x1')).toBe('100');
    expect(needle.getAttribute('y1')).toBe('87.5');
    const transform = needle.getAttribute('transform') ?? '';
    expect(transform).toMatch(/^rotate\(-?[\d.]+ 100 87.5\)$/);
  });

  it('needle angle equals phase difference; 0° = in sync', () => {
    const sync = render(<Synchroscope phaseDegrees={0} />);
    expect(getNeedle(sync.container).getAttribute('transform')).toBe('rotate(0 100 87.5)');
    sync.unmount();

    const pos = render(<Synchroscope phaseDegrees={45} />);
    expect(getNeedle(pos.container).getAttribute('transform')).toBe('rotate(45 100 87.5)');
    pos.unmount();

    const neg = render(<Synchroscope phaseDegrees={-90} />);
    expect(getNeedle(neg.container).getAttribute('transform')).toBe('rotate(-90 100 87.5)');
  });

  it('has a green zone at 0° and red zones at the edges', () => {
    const { container } = render(<Synchroscope phaseDegrees={0} />);
    expect(container.querySelector('.zone-green')).not.toBeNull();
    expect(container.querySelectorAll('.zone-red').length).toBeGreaterThanOrEqual(1);
  });

  it('tabular-nums digital readout of phase degrees', () => {
    render(<Synchroscope phaseDegrees={30} />);
    const readout = screen.getByTestId('readout');
    expect(readout.getAttribute('class')).toContain('tabular-nums');
    expect(readout.textContent).toContain('30');
    expect(readout.textContent).toContain('°');
  });

  it('renders optional generatorName', () => {
    render(<Synchroscope phaseDegrees={0} generatorName="Turbine 1" />);
    expect(screen.getByText('Turbine 1')).toBeInTheDocument();
  });

  it('works without generatorName', () => {
    const { container } = render(<Synchroscope phaseDegrees={10} />);
    expect(container.querySelector('.generator-name')).toBeNull();
  });
});
