import { useEffect, useRef } from 'react';

/**
 * AtmosphericOverlay — Light-reactive dust particles + dirty-lens optical bloom
 * for the RBMK-1000 control room.
 *
 * A full-viewport, non-interactive `<canvas>` (fixed inset-0, z-40,
 * pointer-events-none, transparent) rendered with `mix-blend-screen` on top of
 * the scene. Every frame the canvas is cleared with `ctx.clearRect()` — never
 * an opaque dark fill — and ~50 slow-drifting dust motes are redrawn.
 *
 * Dust behaviour:
 *  - Near-invisible in dark regions (tiny base opacity).
 *  - Dynamically illuminated by nearby light sources: any element carrying
 *    `[data-light-source]`. Light color is sampled from the source element
 *    (explicit `data-light-color`, `data-light-source="<color>"`, `data-state`
 *    semantics, Tailwind color classes, or computed styles) and resolves to
 *    red / amber / emerald family colors. Opacity + tint track proximity with
 *    smoothing; disabled / inactive sources are skipped.
 *  - Gently scatters when the cursor passes through (radial impulse that
 *    decays back to a slow drift). Listens on `window` because the canvas
 *    itself never captures pointer events.
 *
 * Dirty-lens bloom: a subtle `mix-blend-screen` halation vignette
 * `radial-gradient(circle at center, rgba(255,255,255,0.025) 0%, transparent
 * 65%)`; every gradient stop is transparent. Animation runs on
 * `requestAnimationFrame` and is fully cleaned up on unmount.
 */

/* ------------------------------------------------------------------ types */

export type RGB = [number, number, number];

export interface LightSource {
  /** Center x in viewport (canvas) pixels. */
  x: number;
  /** Center y in viewport (canvas) pixels. */
  y: number;
  /** Radius (px) of influence, element extent + falloff. */
  radius: number;
  /** Emission color. */
  color: RGB;
  /** Emission strength 0..1. */
  intensity: number;
}

export interface DustMote {
  x: number;
  y: number;
  /** Slow random-direction drift velocity (px/frame). */
  vx: number;
  vy: number;
  /** Transient scatter velocity from cursor (px/frame), decays to 0. */
  scatterX: number;
  scatterY: number;
  /** Radius in px (1–2 px diameter dust speck). */
  radius: number;
  /** 0..1 current illumination, smoothed. */
  light: number;
  /** Current illumination color, smoothed. */
  lightColor: RGB;
  /** Frames until drift direction is re-randomized. */
  driftTimer: number;
  /** Per-mote phase for gentle wobble. */
  phase: number;
}

/* --------------------------------------------------------------- constants */

/** Approximately 50 dust motes. */
export const DUST_MOTE_COUNT = 50;

/** Elements with this attribute emit light. */
export const LIGHT_SOURCE_SELECTOR = '[data-light-source]';

/** Subtle dirty-lens halation vignette. Every gradient stop is transparent. */
export const HALATION_VIGNETTE =
  'radial-gradient(circle at center, rgba(255,255,255,0.025) 0%, transparent 65%)';

/** CSS class enabling screen blending. */
export const MIX_BLEND_SCREEN_CLASS = 'mix-blend-screen';

/** Required non-interactive overlay classes. */
export const OVERLAY_CLASSES =
  'fixed inset-0 z-[var(--z-atmospheric)] pointer-events-none bg-transparent';

/** Near-invisible opacity in dark regions. */
const BASE_OPACITY = 0.015;
/** Opacity of a fully illuminated mote. */
const MAX_OPACITY = 0.55;
/** Mote radius range (px) → 1–2 px specks. */
const MOTE_MIN_RADIUS = 0.5;
const MOTE_MAX_RADIUS = 1.0;
/** Slow random drift speed (px/frame). */
const DRIFT_SPEED = 0.08;
/** Extra per-frame wobble amplitude (px). */
const WOBBLE = 0.01;
/** Frames between drift re-randomization. */
const DRIFT_RETARGET_MIN = 180;
const DRIFT_RETARGET_MAX = 480;
/** Cursor scatter radius (px). */
const SCATTER_RADIUS = 70;
/** Cursor scatter impulse strength. */
const SCATTER_STRENGTH = 0.45;
/** Scatter velocity decay per frame. */
const SCATTER_DECAY = 0.9;
/** Clamp on accumulated scatter velocity. */
const MAX_SCATTER = 2.0;
/** Light smoothing factor per frame (0..1). */
const LIGHT_SMOOTHING = 0.07;
/** Falloff padding added to a light source's extent (px). */
const LIGHT_FALLOFF = 120;
/** Nominal frame duration for dt normalization. */
const FRAME_MS = 1000 / 60;
/** Fallback emission color when nothing can be sampled: emerald. */
const FALLBACK_LIGHT_COLOR: RGB = [16, 185, 129];

/* ------------------------------------------------------- light color logic */

/** CSS named colors relevant to a control room (+ tailwind family canon). */
const NAMED_COLORS: Record<string, RGB> = {
  // primary control-room families
  red: [239, 68, 68],
  amber: [245, 158, 11],
  emerald: [16, 185, 129],
  green: [34, 197, 94],
  // CSS / aliases
  orange: [249, 115, 22],
  yellow: [234, 179, 8],
  crimson: [220, 38, 38],
  scarlet: [239, 68, 68],
  white: [255, 255, 255],
  'warm-white': [255, 235, 200],
  // semantic keywords
  alarm: [239, 68, 68],
  error: [239, 68, 68],
  fault: [239, 68, 68],
  critical: [239, 68, 68],
  danger: [239, 68, 68],
  warning: [245, 158, 11],
  caution: [245, 158, 11],
  transitioning: [245, 158, 11],
  normal: [16, 185, 129],
  ok: [16, 185, 129],
  online: [16, 185, 129],
  on: [16, 185, 129],
  active: [16, 185, 129],
};

/** data-state / data-variant values → light family. */
const SEMANTIC_STATE_COLORS: Record<string, RGB> = {
  on: NAMED_COLORS.emerald,
  active: NAMED_COLORS.emerald,
  enabled: NAMED_COLORS.emerald,
  normal: NAMED_COLORS.emerald,
  ok: NAMED_COLORS.emerald,
  healthy: NAMED_COLORS.emerald,
  safe: NAMED_COLORS.emerald,
  sync: NAMED_COLORS.emerald,
  emerald: NAMED_COLORS.emerald,
  green: NAMED_COLORS.emerald,
  transitioning: NAMED_COLORS.amber,
  pending: NAMED_COLORS.amber,
  warning: NAMED_COLORS.amber,
  caution: NAMED_COLORS.amber,
  amber: NAMED_COLORS.amber,
  core: NAMED_COLORS.amber,
  alarm: NAMED_COLORS.red,
  error: NAMED_COLORS.red,
  fault: NAMED_COLORS.red,
  critical: NAMED_COLORS.red,
  danger: NAMED_COLORS.red,
  red: NAMED_COLORS.red,
};

/** Tailwind color families → canonical emission color. */
const TAILWIND_FAMILY_COLORS: Record<string, RGB> = {
  red: NAMED_COLORS.red,
  rose: NAMED_COLORS.red,
  pink: NAMED_COLORS.red,
  amber: NAMED_COLORS.amber,
  orange: NAMED_COLORS.orange,
  yellow: NAMED_COLORS.yellow,
  emerald: NAMED_COLORS.emerald,
  green: NAMED_COLORS.emerald,
  teal: NAMED_COLORS.emerald,
  lime: NAMED_COLORS.emerald,
};

/** Priority when several families appear on one element. */
const FAMILY_PRIORITY = ['red', 'rose', 'pink', 'amber', 'orange', 'yellow', 'emerald', 'green', 'teal', 'lime'];

const TAILWIND_COLOR_RE =
  /(?:^|[\s:])(?:bg|border|stroke|fill|text|ring|ring-offset|outline|shadow|from|via|to|decoration|accent|caret)-(red|rose|pink|amber|orange|yellow|emerald|green|teal|lime)(?:-\d{1,3})?(?:\/\d{1,3})?(?=$|[\s])/g;

const CSS_COLOR_FN_RE = /(rgba?\([^)]*\)|hsla?\([^)]*\))/gi;
const HEX_RE = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/gi;

/* --------------------------------------------------------------- utilities */

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function clampByte(v: number): number {
  return clamp(Math.round(v), 0, 255);
}

function parseChannel(raw: string): number | null {
  const s = raw.trim();
  if (s === '') return null;
  if (s.endsWith('%')) {
    const n = Number.parseFloat(s.slice(0, -1));
    return Number.isFinite(n) ? clampByte((n / 100) * 255) : null;
  }
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? clampByte(n) : null;
}

function parseAlpha(raw: string | undefined): number {
  if (raw === undefined) return 1;
  const s = raw.trim();
  if (s === '') return 1;
  if (s.endsWith('%')) {
    const n = Number.parseFloat(s.slice(0, -1));
    return Number.isFinite(n) ? clamp(n / 100, 0, 1) : 1;
  }
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? clamp(n, 0, 1) : 1;
}

function parseHexColor(hex: string): RGB | null {
  const h = hex.replace('#', '');
  const nib = (c: string) => Number.parseInt(c + c, 16);
  const byte = (i: number) => Number.parseInt(h.slice(i, i + 2), 16);
  if (h.length === 3 || h.length === 4) {
    const r = nib(h[0]);
    const g = nib(h[1]);
    const b = nib(h[2]);
    const a = h.length === 4 ? nib(h[3]) / 255 : 1;
    if (![r, g, b].every(Number.isFinite) || a === 0) return null;
    return [r, g, b];
  }
  if (h.length === 6 || h.length === 8) {
    const r = byte(0);
    const g = byte(2);
    const b = byte(4);
    const a = h.length === 8 ? byte(6) / 255 : 1;
    if (![r, g, b].every(Number.isFinite) || a === 0) return null;
    return [r, g, b];
  }
  return null;
}

/**
 * Parse a CSS color string into RGB. Returns null for empty / transparent /
 * non-color keywords / unparseable input. Alpha-0 colors return null.
 */
export function parseColorString(input: string | null | undefined): RGB | null {
  if (!input) return null;
  const v = input.trim().toLowerCase();
  if (v === '' || v === 'none' || v === 'transparent' || v === 'currentcolor' || v === 'inherit' || v === 'initial') {
    return null;
  }
  // named
  const named = NAMED_COLORS[v];
  if (named) return [named[0], named[1], named[2]];
  // hex
  if (v.startsWith('#')) return parseHexColor(v);
  // rgb()/rgba()
  const fn = v.match(/^rgba?\((.+)\)$/);
  if (fn) {
    const body = fn[1].trim();
    const parts = body.includes(',')
      ? body.split(',')
      : body.replace(/\s*\/\s*/g, ' ').split(/\s+/).filter((p) => p !== '');
    if (parts.length < 3) return null;
    const r = parseChannel(parts[0]);
    const g = parseChannel(parts[1]);
    const b = parseChannel(parts[2]);
    if (r === null || g === null || b === null) return null;
    const alpha = parseAlpha(parts[3]);
    if (alpha === 0) return null;
    return [r, g, b];
  }
  return null;
}

function luminance(c: RGB): number {
  return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
}

/** Parse first parseable, non-black color inside a free-form string. */
function parseColorFromString(s: string | null | undefined): RGB | null {
  if (!s) return null;
  const trimmed = s.trim();
  if (trimmed === '') return null;
  // whole-string first (named / hex / rgb fn)
  const whole = parseColorString(trimmed);
  if (whole) return whole;
  // extract hex + color functions embedded in e.g. box-shadow
  for (const m of trimmed.matchAll(HEX_RE)) {
    const c = parseHexColor(m[0]);
    if (c && luminance(c) > 12) return c;
  }
  for (const m of trimmed.matchAll(CSS_COLOR_FN_RE)) {
    const c = parseColorString(m[0]);
    if (c && luminance(c) > 12) return c;
  }
  return null;
}

function collectClassNames(el: Element): string {
  const parts: string[] = [];
  const push = (node: Element) => {
    const cls = node.getAttribute('class');
    if (cls) parts.push(cls);
  };
  push(el);
  const descendants = el.querySelectorAll('*');
  for (let i = 0; i < descendants.length; i++) push(descendants[i]);
  return parts.join(' ');
}

/** Scan Tailwind-style color classes on an element + descendants. */
function scanClassColor(el: Element): RGB | null {
  const text = collectClassNames(el);
  if (text === '') return null;
  const found = new Set<string>();
  TAILWIND_COLOR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TAILWIND_COLOR_RE.exec(text)) !== null) found.add(m[1]);
  if (found.size === 0) return null;
  for (const family of FAMILY_PRIORITY) {
    if (found.has(family)) {
      const c = TAILWIND_FAMILY_COLORS[family];
      return [c[0], c[1], c[2]];
    }
  }
  return null;
}

/** Sample computed styles for a usable emission color. */
function readComputedColor(el: Element): RGB | null {
  let cs: CSSStyleDeclaration;
  try {
    cs = window.getComputedStyle(el);
  } catch {
    return null;
  }
  const props = [
    'background-color',
    'border-top-color',
    'border-right-color',
    'border-bottom-color',
    'border-left-color',
    'outline-color',
    'fill',
    'stroke',
    'color',
    'box-shadow',
    'text-shadow',
  ];
  for (const prop of props) {
    let raw = '';
    try {
      raw = cs.getPropertyValue(prop);
    } catch {
      raw = '';
    }
    const c = parseColorFromString(raw);
    if (c && luminance(c) > 12) return c;
  }
  return null;
}

function semanticStateColor(el: Element): RGB | null {
  const attrs = ['data-state', 'data-light-state', 'data-variant', 'data-tone', 'data-kind', 'data-status'];
  for (const attr of attrs) {
    const v = el.getAttribute(attr);
    if (!v) continue;
    const key = v.trim().toLowerCase();
    const hit = SEMANTIC_STATE_COLORS[key];
    if (hit) return [hit[0], hit[1], hit[2]];
  }
  return null;
}

/**
 * Resolve the emission color of a light-source element.
 *
 * Priority:
 *   1. explicit `data-light-color`
 *   2. `data-light-source` value when it is itself a color / color keyword
 *      (a bare `data-light-source="true"` is ignored here)
 *   3. semantic `data-state` / `data-variant` (`on`→emerald, `transitioning`
 *      →amber, `alarm`→red, …)
 *   4. Tailwind color classes on the element + descendants
 *      (`bg-emerald-400`, `border-amber-400`, `stroke-red-500`, …)
 *   5. computed styles (`background-color`, borders, `fill`, `stroke`,
 *      `color`, `box-shadow`, …)
 *   6. emerald fallback
 */
export function resolveLightColor(el: Element, attrValue: string | null): RGB {
  const explicit = parseColorString(el.getAttribute('data-light-color'));
  if (explicit) return explicit;
  const fromAttr = parseColorString(attrValue);
  if (fromAttr) return fromAttr;
  const semantic = semanticStateColor(el);
  if (semantic) return semantic;
  const fromClass = scanClassColor(el);
  if (fromClass) return fromClass;
  const fromComputed = readComputedColor(el);
  if (fromComputed) return fromComputed;
  return [FALLBACK_LIGHT_COLOR[0], FALLBACK_LIGHT_COLOR[1], FALLBACK_LIGHT_COLOR[2]];
}

function isInactiveLightSource(el: Element): boolean {
  const value = el.getAttribute('data-light-source');
  if (value !== null) {
    const v = value.trim().toLowerCase();
    if (v === 'false' || v === 'off' || v === 'none' || v === '0' || v === 'inactive') return true;
  }
  if (el.getAttribute('data-light-active') === 'false') return true;
  if (el.getAttribute('data-active') === 'false') return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  if (el.getAttribute('aria-hidden') === 'true') return true;
  if (el.hasAttribute('disabled')) return true;
  if (el.hasAttribute('hidden')) return true;
  return false;
}

/** Collect currently-emitting `[data-light-source]` elements. */
export function sampleLightSources(): LightSource[] {
  const sources: LightSource[] = [];
  if (typeof document === 'undefined') return sources;
  const elements = document.querySelectorAll(LIGHT_SOURCE_SELECTOR);
  elements.forEach((el) => {
    if (isInactiveLightSource(el)) return;
    let rect: DOMRect;
    try {
      rect = el.getBoundingClientRect();
    } catch {
      return;
    }
    const w = rect.width;
    const h = rect.height;
    if (w <= 0 && h <= 0) return; // not rendered / zero-size
    const cx = rect.left + w / 2;
    const cy = rect.top + h / 2;
    const color = resolveLightColor(el, el.getAttribute('data-light-source'));
    const rawIntensity = Number.parseFloat(el.getAttribute('data-light-intensity') ?? '1');
    const intensity = clamp(Number.isFinite(rawIntensity) ? rawIntensity : 1, 0, 1);
    const extent = Math.max(w, h) / 2;
    sources.push({
      x: cx,
      y: cy,
      radius: extent + LIGHT_FALLOFF,
      color,
      intensity,
    });
  });
  return sources;
}

/* --------------------------------------------------------- mote simulation */

function createMote(width: number, height: number): DustMote {
  const angle = rand(0, Math.PI * 2);
  const speed = rand(0.015, DRIFT_SPEED);
  return {
    x: rand(0, Math.max(1, width)),
    y: rand(0, Math.max(1, height)),
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    scatterX: 0,
    scatterY: 0,
    radius: rand(MOTE_MIN_RADIUS, MOTE_MAX_RADIUS),
    light: 0,
    lightColor: [FALLBACK_LIGHT_COLOR[0], FALLBACK_LIGHT_COLOR[1], FALLBACK_LIGHT_COLOR[2]],
    driftTimer: rand(DRIFT_RETARGET_MIN, DRIFT_RETARGET_MAX),
    phase: rand(0, Math.PI * 2),
  };
}

/** Illumination contributed by all sources at a mote position. */
function computeIllumination(
  mote: DustMote,
  sources: LightSource[],
): { light: number; color: RGB } {
  let light = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  let weight = 0;
  for (const s of sources) {
    if (s.intensity <= 0) continue;
    const dx = s.x - mote.x;
    const dy = s.y - mote.y;
    const dist = Math.hypot(dx, dy);
    if (dist >= s.radius) continue;
    const falloff = 1 - dist / s.radius;
    const w = falloff * falloff * s.intensity; // smooth quadratic falloff
    if (w <= 0) continue;
    light += w;
    r += s.color[0] * w;
    g += s.color[1] * w;
    b += s.color[2] * w;
    weight += w;
  }
  const color: RGB =
    weight > 0
      ? [r / weight, g / weight, b / weight]
      : [mote.lightColor[0], mote.lightColor[1], mote.lightColor[2]];
  return { light: clamp(light, 0, 1), color };
}

function updateMote(
  mote: DustMote,
  sources: LightSource[],
  dt: number,
  width: number,
  height: number,
  timeMs: number,
): void {
  // --- slow random-direction drift, re-randomized occasionally
  mote.driftTimer -= dt;
  if (mote.driftTimer <= 0) {
    const angle = rand(0, Math.PI * 2);
    const speed = rand(0.015, DRIFT_SPEED);
    mote.vx = Math.cos(angle) * speed;
    mote.vy = Math.sin(angle) * speed;
    mote.driftTimer = rand(DRIFT_RETARGET_MIN, DRIFT_RETARGET_MAX);
  }

  // --- scatter decays back to drift
  mote.scatterX *= SCATTER_DECAY;
  mote.scatterY *= SCATTER_DECAY;
  if (Math.abs(mote.scatterX) < 0.001) mote.scatterX = 0;
  if (Math.abs(mote.scatterY) < 0.001) mote.scatterY = 0;

  // --- illumination (smoothed)
  const { light, color } = computeIllumination(mote, sources);
  mote.light += (light - mote.light) * LIGHT_SMOOTHING;
  mote.lightColor[0] += (color[0] - mote.lightColor[0]) * LIGHT_SMOOTHING;
  mote.lightColor[1] += (color[1] - mote.lightColor[1]) * LIGHT_SMOOTHING;
  mote.lightColor[2] += (color[2] - mote.lightColor[2]) * LIGHT_SMOOTHING;

  // --- integrate motion (+ tiny organic wobble)
  const wobbleX = Math.sin(timeMs * 0.001 + mote.phase) * WOBBLE;
  const wobbleY = Math.cos(timeMs * 0.0011 + mote.phase * 1.3) * WOBBLE;
  mote.x += (mote.vx + mote.scatterX + wobbleX) * dt;
  mote.y += (mote.vy + mote.scatterY + wobbleY) * dt;

  // --- wrap around viewport edges
  const pad = 4;
  if (mote.x < -pad) mote.x = width + pad;
  else if (mote.x > width + pad) mote.x = -pad;
  if (mote.y < -pad) mote.y = height + pad;
  else if (mote.y > height + pad) mote.y = -pad;
}

function drawMote(ctx: CanvasRenderingContext2D, mote: DustMote): void {
  const alpha = BASE_OPACITY + mote.light * (MAX_OPACITY - BASE_OPACITY);
  if (alpha <= 0) return;
  const tint = clamp(mote.light, 0, 1);
  const r = clampByte(lerp(255, mote.lightColor[0], tint));
  const g = clampByte(lerp(255, mote.lightColor[1], tint));
  const b = clampByte(lerp(255, mote.lightColor[2], tint));
  const color = `rgb(${r}, ${g}, ${b})`;
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.fillStyle = color;
  // dirty-lens bloom halo around lit motes (still screen-blended, no opaque paint)
  ctx.shadowColor = `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
  ctx.shadowBlur = mote.light * 6;
  ctx.beginPath();
  ctx.arc(mote.x, mote.y, mote.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}

/* -------------------------------------------------------------- component */

export function AtmosphericOverlay() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
    } catch {
      ctx = null;
    }
    if (!ctx) return; // e.g. jsdom without canvas support; overlay stays inert

    const context = ctx;
    let disposed = false;
    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let lastTime = 0;
    const motes: DustMote[] = [];

    const resize = () => {
      const w = window.innerWidth || document.documentElement.clientWidth || 1;
      const h = window.innerHeight || document.documentElement.clientHeight || 1;
      dpr = window.devicePixelRatio || 1;
      width = w;
      height = h;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      try {
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
      } catch {
        /* noop */
      }
      // keep motes inside the viewport after resize
      for (const mote of motes) {
        mote.x = clamp(mote.x, 0, width);
        mote.y = clamp(mote.y, 0, height);
      }
    };

    const spawnMotes = () => {
      motes.length = 0;
      for (let i = 0; i < DUST_MOTE_COUNT; i++) motes.push(createMote(width, height));
    };

    const onMouseMove = (e: MouseEvent) => {
      const mx = e.clientX;
      const my = e.clientY;
      for (const mote of motes) {
        const dx = mote.x - mx;
        const dy = mote.y - my;
        const d = Math.hypot(dx, dy);
        if (d >= SCATTER_RADIUS) continue;
        if (d < 0.0001) {
          // cursor exactly on mote: nudge in a random direction
          const a = rand(0, Math.PI * 2);
          mote.scatterX += Math.cos(a) * SCATTER_STRENGTH;
          mote.scatterY += Math.sin(a) * SCATTER_STRENGTH;
        } else {
          const force = (1 - d / SCATTER_RADIUS) * SCATTER_STRENGTH;
          mote.scatterX += (dx / d) * force;
          mote.scatterY += (dy / d) * force;
        }
        mote.scatterX = clamp(mote.scatterX, -MAX_SCATTER, MAX_SCATTER);
        mote.scatterY = clamp(mote.scatterY, -MAX_SCATTER, MAX_SCATTER);
      }
    };

    const frame = (now: number) => {
      if (disposed) return;
      const dt = lastTime === 0 ? 1 : clamp((now - lastTime) / FRAME_MS, 0.25, 3);
      lastTime = now;

      // ALWAYS clear — never an opaque dark fill.
      context.clearRect(0, 0, width, height);

      const sources = sampleLightSources();
      for (const mote of motes) {
        updateMote(mote, sources, dt, width, height, now);
        drawMote(context, mote);
      }

      rafId = requestAnimationFrame(frame);
    };

    resize();
    spawnMotes();

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMouseMove, { passive: true });

    rafId = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      role="presentation"
      className={`${OVERLAY_CLASSES} ${MIX_BLEND_SCREEN_CLASS} block h-full w-full atmospheric-canvas`}
      style={{
        backgroundImage: HALATION_VIGNETTE,
        backgroundColor: 'transparent',
      }}
    />
  );
}

export default AtmosphericOverlay;