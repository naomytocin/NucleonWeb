import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import CRTOverlay from './CRTOverlay';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CRTOverlay', () => {
  it('renders the scanline layer and a CSS noise fallback when WebGL is unavailable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);

    const { container } = render(<CRTOverlay intensity={80} themeKey="flexoki-dark" />);
    const root = container.querySelector('[data-testid="crt-overlay"]') as HTMLElement | null;

    expect(root).not.toBeNull();
    expect(root?.classList.contains('crt-root')).toBe(true);
    expect(root?.classList.contains('crt-root--full')).toBe(true);
    expect(root?.getAttribute('aria-hidden')).toBe('true');
    expect(root?.getAttribute('data-renderer')).toBe('fallback');
    expect(root?.style.getPropertyValue('--crt-i')).toBe('0.80');
    expect(container.querySelector('.crt-scan')).not.toBeNull();
    expect(container.querySelector('.crt-noise')).not.toBeNull();
  });

  it('uses the soft band class for low intensity', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    const { container } = render(<CRTOverlay intensity={25} />);
    const root = container.querySelector('[data-testid="crt-overlay"]') as HTMLElement | null;
    expect(root?.classList.contains('crt-root--soft')).toBe(true);
    expect(root?.style.getPropertyValue('--crt-i')).toBe('0.25');
  });

  it('renders nothing when intensity is zero', () => {
    const { container } = render(<CRTOverlay intensity={0} />);
    expect(container.firstChild).toBeNull();
  });
});
