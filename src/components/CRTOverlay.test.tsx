import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import CRTOverlay from './CRTOverlay';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CRTOverlay', () => {
  it('renders the scanline layer and a CSS noise fallback when WebGL is unavailable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);

    const { container } = render(<CRTOverlay level="full" themeKey="flexoki-dark" />);
    const root = container.querySelector('[data-testid="crt-overlay"]');

    expect(root).not.toBeNull();
    expect(root?.classList.contains('crt-root')).toBe(true);
    expect(root?.classList.contains('crt-root--full')).toBe(true);
    expect(root?.getAttribute('aria-hidden')).toBe('true');
    expect(root?.getAttribute('data-renderer')).toBe('fallback');
    expect(container.querySelector('.crt-scan')).not.toBeNull();
    expect(container.querySelector('.crt-noise')).not.toBeNull();
  });

  it('uses the soft intensity class for the soft level', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    const { container } = render(<CRTOverlay level="soft" />);
    expect(container.querySelector('.crt-root--soft')).not.toBeNull();
  });

  it('renders nothing when the level is off', () => {
    const { container } = render(<CRTOverlay level="off" />);
    expect(container.firstChild).toBeNull();
  });
});
