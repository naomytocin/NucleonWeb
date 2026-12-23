import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, JSX } from 'react';
import { crtBand } from '../lib/crt';

/**
 * CRTOverlay — full-viewport CRT glass effect.
 *
 * Three layers:
 *  1. A WebGL fragment shader (screen-space overlay) that adds animated film
 *     grain, a slow rolling refresh band, static dust specks, drifting motes,
 *     soft glass smudges and a top-left reflection sheen. The phosphor tint is
 *     read from the active theme's CSS variables (`--accent`, `--fg-strong`).
 *  2. A CSS layer with dark scanlines, a faint RGB aperture grille, curved
 *     corner darkening and a tube vignette.
 *  3. A CSS-only film-noise fallback when WebGL is unavailable.
 *
 * The overlay is non-interactive (`pointer-events: none`, `aria-hidden`).
 * Motion (grain stepping, band, motes, flicker) is disabled when the user
 * prefers reduced motion; static scanlines/vignette remain. Effect strength
 * scales continuously with the 0..100 `intensity` prop (0 renders nothing).
 */

export interface CRTOverlayProps {
  /** Effect strength, 0..100. */
  intensity: number;
  /** Change this (for example the theme id) to re-read the phosphor tint. */
  themeKey?: string;
}

type RGB = [number, number, number];

const VERTEX_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

varying vec2 vUv;
uniform vec2 uRes;
uniform float uTime;
uniform float uMotion;
uniform float uIntensity;
uniform vec3 uTint;
uniform vec3 uPaper;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 px = gl_FragCoord.xy;
  vec2 dUv = uv * vec2(aspect, 1.0);
  float time = uTime * uMotion;

  // Film grain, stepped at 24 fps so it shimmers like film instead of boiling.
  float frame = floor(uTime * 24.0) * uMotion;
  float g1 = hash21(px + vec2(frame * 12.9898, frame * 78.233));
  float g2 = hash21(floor(px * 0.5) + vec2(frame * 3.17, frame * 7.71));
  float grain = (g1 - 0.5) * 0.12 + (g2 - 0.5) * 0.09;

  // Slow rolling refresh band (plus a fainter second harmonic).
  float bandY = fract(time * 0.042 + 0.18);
  float band = exp(-pow((uv.y - bandY) * 11.0, 2.0));
  float band2 = exp(-pow((uv.y - fract(time * 0.019 + 0.62)) * 22.0, 2.0));
  float flicker = 1.0 + uMotion * (0.012 * sin(uTime * 41.0) + 0.008 * sin(uTime * 13.7 + 1.3));
  float bandAmt = (band * 0.04 + band2 * 0.014) * uIntensity * flicker;

  // Static dust specks on the glass, sampled at three sparse scales.
  float specks = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 grid = dUv * (22.0 + fi * 19.0) + vec2(fi * 13.7, fi * 5.3);
    vec2 cell = floor(grid);
    vec2 f = fract(grid) - 0.5;
    float present = step(0.93, hash21(cell + fi * 7.7));
    vec2 off = (vec2(hash21(cell + 1.3), hash21(cell + 9.1)) - 0.5) * 0.55;
    float rad = mix(0.02, 0.10, hash21(cell + 4.2));
    float s = smoothstep(rad, 0.0, length(f - off));
    specks += present * s * (0.4 + 0.6 * hash21(cell + 2.9));
  }
  specks = min(specks, 1.0);

  // Soft cloudy smudges.
  float smudge = vnoise(dUv * 3.5 + 2.3) * vnoise(dUv * 8.0 + 7.1);
  smudge = smoothstep(0.42, 0.85, smudge);

  // Slow drifting motes near the glass.
  float motes = 0.0;
  for (int j = 0; j < 2; j++) {
    float fj = float(j);
    vec2 mUv = dUv * (5.0 + fj * 3.5);
    mUv.y += time * (0.02 + fj * 0.011);
    mUv.x += sin(time * 0.06 + fj * 2.0) * 0.25;
    vec2 mc = floor(mUv);
    vec2 mf = fract(mUv) - 0.5;
    float mr = hash21(mc + fj * 3.3);
    vec2 mo = (vec2(hash21(mc + 11.1), hash21(mc + 5.7)) - 0.5) * 0.7;
    float md = smoothstep(0.12, 0.0, length(mf - mo));
    float twinkle = 0.55 + 0.45 * sin(uTime * 0.8 + mr * 19.0);
    motes += step(0.93, mr) * md * mix(1.0, twinkle, uMotion);
  }
  motes = min(motes, 1.0);

  // Reflection sheen across the top-left of the glass.
  vec2 sp = (uv - vec2(0.2, 0.1)) * vec2(1.0, 1.7);
  float sheen = exp(-dot(sp, sp) * 5.5);

  float dustAmt = (specks * 0.2 + smudge * 0.05 + motes * 0.12) * uIntensity;

  // Compose darkening (negative grain) and light (positive grain + glows).
  float dark = max(0.0, -grain) * (0.10 + 0.20 * uIntensity);
  float light = max(0.0, grain) * (0.08 + 0.22 * uIntensity)
    + bandAmt
    + dustAmt
    + sheen * 0.05 * uIntensity;
  float total = clamp(dark + light, 0.0, 0.9);

  float toneMix = hash21(px * 0.37 + 17.0);
  vec3 lightCol = mix(uPaper, uTint, 0.35 + 0.3 * toneMix);
  vec3 col = total > 0.0001
    ? mix(vec3(0.0), lightCol, clamp(light / (dark + light + 0.0001), 0.0, 1.0))
    : vec3(0.0);

  gl_FragColor = vec4(col, total);
}
`;

function parseCssColor(raw: string, fallback: RGB): RGB {
  const value = raw.trim();
  if (!value) return fallback;
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1];
    if (h.length === 3) {
      return [parseInt(h[0] + h[0], 16) / 255, parseInt(h[1] + h[1], 16) / 255, parseInt(h[2] + h[2], 16) / 255];
    }
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
  }
  const rgb = value.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgb) return [Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255];
  return fallback;
}

function readThemeColors(): { tint: RGB; paper: RGB } {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { tint: [0.85, 0.44, 0.17], paper: [1, 0.99, 0.94] };
  }
  const styles = getComputedStyle(document.documentElement);
  return {
    tint: parseCssColor(styles.getPropertyValue('--accent'), [0.85, 0.44, 0.17]),
    paper: parseCssColor(styles.getPropertyValue('--fg-strong'), [1, 0.99, 0.94]),
  };
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('[CRTOverlay] shader compile failed:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function CRTOverlay({ intensity, themeKey }: CRTOverlayProps): JSX.Element | null {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [shaderFailed, setShaderFailed] = useState(false);
  const normalized = Math.min(1, Math.max(0, intensity / 100));
  const paramsRef = useRef({
    intensity: normalized,
    ...readThemeColors(),
  });

  // Keep shader parameters in sync with the selected intensity and active theme.
  useEffect(() => {
    paramsRef.current.intensity = Math.min(1, Math.max(0, intensity / 100));
    const colors = readThemeColors();
    paramsRef.current.tint = colors.tint;
    paramsRef.current.paper = colors.paper;
  }, [intensity, themeKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let gl: WebGLRenderingContext | null = null;
    try {
      gl = (canvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        powerPreference: 'low-power',
      }) || canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    } catch {
      gl = null;
    }
    if (!gl) {
      setShaderFailed(true);
      return;
    }
    const context = gl;

    const vertex = compileShader(context, context.VERTEX_SHADER, VERTEX_SHADER);
    const fragment = compileShader(context, context.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = context.createProgram();
    if (!vertex || !fragment || !program) {
      setShaderFailed(true);
      return;
    }
    context.attachShader(program, vertex);
    context.attachShader(program, fragment);
    context.linkProgram(program);
    if (!context.getProgramParameter(program, context.LINK_STATUS)) {
      console.warn('[CRTOverlay] program link failed:', context.getProgramInfoLog(program));
      setShaderFailed(true);
      return;
    }
    context.useProgram(program);
    context.deleteShader(vertex);
    context.deleteShader(fragment);

    const buffer = context.createBuffer();
    context.bindBuffer(context.ARRAY_BUFFER, buffer);
    context.bufferData(
      context.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      context.STATIC_DRAW,
    );
    const aPos = context.getAttribLocation(program, 'aPos');
    context.enableVertexAttribArray(aPos);
    context.vertexAttribPointer(aPos, 2, context.FLOAT, false, 0, 0);

    const uRes = context.getUniformLocation(program, 'uRes');
    const uTime = context.getUniformLocation(program, 'uTime');
    const uMotion = context.getUniformLocation(program, 'uMotion');
    const uIntensity = context.getUniformLocation(program, 'uIntensity');
    const uTint = context.getUniformLocation(program, 'uTint');
    const uPaper = context.getUniformLocation(program, 'uPaper');

    const reducedMotion =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    context.uniform1f(uMotion, reducedMotion ? 0 : 1);

    let disposed = false;
    let rafId = 0;

    const resize = () => {
      const w = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
      const h = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const cw = Math.max(1, Math.floor(w * dpr));
      const ch = Math.max(1, Math.floor(h * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      context.viewport(0, 0, cw, ch);
      context.uniform2f(uRes, cw, ch);
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
    };

    resize();
    window.addEventListener('resize', resize);
    canvas.addEventListener('webglcontextlost', onContextLost);

    const started = performance.now();
    const frame = (now: number) => {
      if (disposed) return;
      const params = paramsRef.current;
      context.uniform1f(uTime, (now - started) / 1000);
      context.uniform1f(uIntensity, params.intensity);
      context.uniform3f(uTint, params.tint[0], params.tint[1], params.tint[2]);
      context.uniform3f(uPaper, params.paper[0], params.paper[1], params.paper[2]);
      context.clearColor(0, 0, 0, 0);
      context.clear(context.COLOR_BUFFER_BIT);
      context.drawArrays(context.TRIANGLES, 0, 6);
      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      context.deleteBuffer(buffer);
      context.deleteProgram(program);
      // Do not call WEBGL_lose_context here: under React StrictMode the effect
      // remounts on the same canvas, and a lost context cannot be reused.
    };
  }, []);

  if (normalized <= 0) return null;

  return (
    <div
      className={`crt-root crt-root--${crtBand(intensity)}`}
      aria-hidden="true"
      data-testid="crt-overlay"
      data-renderer={shaderFailed ? 'fallback' : 'shader'}
      style={{ '--crt-i': normalized.toFixed(2) } as CSSProperties}
    >
      {shaderFailed ? <div className="crt-noise" /> : <canvas ref={canvasRef} className="crt-canvas" />}
      <div className="crt-scan" />
    </div>
  );
}

export default CRTOverlay;
