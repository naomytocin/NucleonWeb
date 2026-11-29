import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AtmosphericOverlay,
  DUST_MOTE_COUNT,
  HALATION_VIGNETTE,
  LIGHT_SOURCE_SELECTOR,
  MIX_BLEND_SCREEN_CLASS,
  OVERLAY_CLASSES,
  parseColorString,
  resolveLightColor,
  sampleLightSources,
} from './AtmosphericOverlay';

/* ------------------------------------------------------------------ mocks */

function createMockCtx() {
  return {
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    setTransform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    globalAlpha: 1,
    fillStyle: '',
    shadowColor: '',
    shadowBlur: 0,
    globalCompositeOperation: 'source-over',
  };
}

type MockCtx = ReturnType<typeof createMockCtx>;

let rafCallback: FrameRequestCallback | null = null;

function mockCanvasContext(ctx: MockCtx) {
  return vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
}

function rect(overrides: Partial<DOMRect> = {}): DOMRect {
  return {
    left: 100,
    top: 100,
    width: 50,
    height: 50,
    right: 150,
    bottom: 150,
    x: 100,
    y: 100,
    toJSON: () => ({}),
    ...overrides,
  } as DOMRect;
}

beforeEach(() => {
  rafCallback = null;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    rafCallback = cb;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

/* ------------------------------------------------------------------ tests */

describe('AtmosphericOverlay rendering', () => {
  it('renders a non-interactive full-viewport transparent canvas', () => {
    const ctx = createMockCtx();
    mockCanvasContext(ctx);

    const { container } = render(<AtmosphericOverlay />);
    const canvas = container.querySelector('canvas');

    expect(canvas).not.toBeNull();
    expect(canvas!.tagName).toBe('CANVAS');

    for (const cls of [
      'fixed',
      'inset-0',
      'z-[var(--z-atmospheric)]',
      'pointer-events-none',
      'bg-transparent',
      MIX_BLEND_SCREEN_CLASS,
    ]) {
      expect(canvas!.classList.contains(cls)).toBe(true);
    }

    expect(OVERLAY_CLASSES.split(' ')).toEqual(
      expect.arrayContaining(['fixed', 'inset-0', 'z-[var(--z-atmospheric)]', 'pointer-events-none', 'bg-transparent']),
    );
    expect(canvas!.getAttribute('aria-hidden')).toBe('true');
  });

  it('applies a subtle mix-blend-screen halation vignette with transparent stops', () => {
    expect(HALATION_VIGNETTE).toBe(
      'radial-gradient(circle at center, rgba(255,255,255,0.025) 0%, transparent 65%)',
    );

    const ctx = createMockCtx();
    mockCanvasContext(ctx);

    const { container } = render(<AtmosphericOverlay />);
    const canvas = container.querySelector('canvas')!;

    expect(canvas.classList.contains('mix-blend-screen')).toBe(true);
    const style = `${canvas.getAttribute('style') ?? ''} ${canvas.style.backgroundImage}`;
    expect(style).toContain('radial-gradient');
    expect(style).toContain('transparent');
  });

  it('fills the viewport', () => {
    const ctx = createMockCtx();
    mockCanvasContext(ctx);

    const { container } = render(<AtmosphericOverlay />);
    const canvas = container.querySelector('canvas')!;

    expect(canvas.classList.contains('inset-0')).toBe(true);
    expect(canvas.classList.contains('h-full')).toBe(true);
    expect(canvas.classList.contains('w-full')).toBe(true);
    expect(canvas.width).toBeGreaterThan(0);
    expect(canvas.height).toBeGreaterThan(0);
  });
});

describe('AtmosphericOverlay animation', () => {
  it('clears with clearRect each frame and never paints an opaque dark fill', () => {
    const ctx = createMockCtx();
    mockCanvasContext(ctx);

    render(<AtmosphericOverlay />);
    expect(typeof rafCallback).toBe('function');

    rafCallback!(16);
    rafCallback!(32);

    expect(ctx.clearRect).toHaveBeenCalledTimes(2);
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, expect.any(Number), expect.any(Number));
    expect(ctx.fillRect).not.toHaveBeenCalled();
    expect(ctx.globalCompositeOperation).not.toBe('copy');
  });

  it('renders ~50 small dust motes per frame', () => {
    const ctx = createMockCtx();
    mockCanvasContext(ctx);

    render(<AtmosphericOverlay />);
    rafCallback!(16);

    expect(DUST_MOTE_COUNT).toBe(50);
    expect(ctx.arc).toHaveBeenCalledTimes(DUST_MOTE_COUNT);
    expect(ctx.fill).toHaveBeenCalledTimes(DUST_MOTE_COUNT);
    // small circles, 1–2 px specks
    for (const call of ctx.arc.mock.calls) {
      const radius = call[2] as number;
      expect(radius).toBeGreaterThanOrEqual(0.5);
      expect(radius).toBeLessThanOrEqual(1.0);
    }
  });

  it('scatters dust motes near the cursor on mouse move', () => {
    const ctx = createMockCtx();
    mockCanvasContext(ctx);

    render(<AtmosphericOverlay />);
    rafCallback!(16);
    const positionsBefore = ctx.arc.mock.calls.map((c) => [c[0] as number, c[1] as number] as const);
    expect(positionsBefore.length).toBe(DUST_MOTE_COUNT);

    // park the cursor exactly on the first mote
    const [moteX, moteY] = positionsBefore[0];
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: moteX, clientY: moteY, bubbles: true }));

    ctx.arc.mockClear();
    rafCallback!(32);
    const positionsAfter = ctx.arc.mock.calls.map((c) => [c[0] as number, c[1] as number] as const);

    expect(positionsAfter.length).toBe(positionsBefore.length);
    const moved = Math.hypot(positionsAfter[0][0] - moteX, positionsAfter[0][1] - moteY);
    // scattered noticeably further than ordinary slow drift
    expect(moved).toBeGreaterThan(0.2);
  });

  it('cleans up listeners and animation frame on unmount', () => {
    const ctx = createMockCtx();
    mockCanvasContext(ctx);
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const { unmount } = render(<AtmosphericOverlay />);
    rafCallback!(16);
    unmount();

    expect(removeSpy).toHaveBeenCalledWith('mousemove', expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function));
  });

  it('does not throw when a 2D context is unavailable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    expect(() => render(<AtmosphericOverlay />)).not.toThrow();
  });
});

describe('light source sampling', () => {
  it('samples elements carrying [data-light-source]', () => {
    const btn = document.createElement('button');
    btn.setAttribute('data-light-source', 'true');
    btn.getBoundingClientRect = () => rect();
    document.body.appendChild(btn);

    const sources = sampleLightSources();
    expect(sources.length).toBe(1);
    expect(LIGHT_SOURCE_SELECTOR).toBe('[data-light-source]');
  });

  it('ignores inactive / disabled light sources', () => {
    const disabled = document.createElement('button');
    disabled.setAttribute('data-light-source', 'true');
    disabled.setAttribute('disabled', '');
    disabled.getBoundingClientRect = () => rect();
    document.body.appendChild(disabled);

    const off = document.createElement('div');
    off.setAttribute('data-light-source', 'false');
    off.getBoundingClientRect = () => rect();
    document.body.appendChild(off);

    expect(sampleLightSources().length).toBe(0);
  });

  it('determines red / amber / emerald light color', () => {
    const cases: Array<{ setup: (el: HTMLElement) => void; expect: 'red' | 'amber' | 'emerald' }> = [
      { setup: (el) => el.classList.add('bg-red-500'), expect: 'red' },
      { setup: (el) => el.classList.add('border-amber-400'), expect: 'amber' },
      { setup: (el) => el.classList.add('bg-emerald-400'), expect: 'emerald' },
      { setup: (el) => el.setAttribute('data-state', 'alarm'), expect: 'red' },
      { setup: (el) => el.setAttribute('data-state', 'transitioning'), expect: 'amber' },
      { setup: (el) => el.setAttribute('data-state', 'on'), expect: 'emerald' },
    ];

    for (const { setup, expect: family } of cases) {
      const el = document.createElement('button');
      el.setAttribute('data-light-source', 'true');
      el.getBoundingClientRect = () => rect();
      setup(el);
      document.body.appendChild(el);

      const [src] = sampleLightSources();
      expect(src).toBeDefined();
      if (family === 'red') expect(src.color[0]).toBeGreaterThan(src.color[1]);
      if (family === 'amber') expect(src.color[0]).toBeGreaterThan(src.color[2]);
      if (family === 'emerald') expect(src.color[1]).toBeGreaterThan(src.color[0]);

      document.body.removeChild(el);
    }
  });

  it('honors an explicit data-light-color', () => {
    const el = document.createElement('div');
    el.setAttribute('data-light-source', 'true');
    el.setAttribute('data-light-color', '#f59e0b');
    el.getBoundingClientRect = () => rect();
    document.body.appendChild(el);

    const [src] = sampleLightSources();
    expect(src.color).toEqual([245, 158, 11]);
  });
});

describe('color parsing', () => {
  it('parses named + hex + rgb colors and rejects transparent', () => {
    expect(parseColorString('red')).toEqual([239, 68, 68]);
    expect(parseColorString('amber')).toEqual([245, 158, 11]);
    expect(parseColorString('emerald')).toEqual([16, 185, 129]);
    expect(parseColorString('#ffffff')).toEqual([255, 255, 255]);
    expect(parseColorString('#fff')).toEqual([255, 255, 255]);
    expect(parseColorString('rgb(16, 185, 129)')).toEqual([16, 185, 129]);
    expect(parseColorString('rgba(239, 68, 68, 0.5)')).toEqual([239, 68, 68]);
    expect(parseColorString('transparent')).toBeNull();
    expect(parseColorString('rgba(0,0,0,0)')).toBeNull();
    expect(parseColorString('')).toBeNull();
    expect(parseColorString(null)).toBeNull();
  });

  it('resolveLightColor falls back to emerald', () => {
    const el = document.createElement('div');
    el.setAttribute('data-light-source', 'true');
    const c = resolveLightColor(el, 'true');
    expect(c).toEqual([16, 185, 129]);
  });
});