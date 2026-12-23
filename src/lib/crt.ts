/**
 * CRT display-effect settings.
 *
 * Intensity is a number from 0 to 100:
 *   0        — CRT overlay and phosphor glow are off.
 *   1..45    — soft glow band.
 *   46..100  — full glow band (more glow layers; scales with intensity).
 *
 * The value drives the WebGL CRTOverlay through its `intensity` prop and is
 * mirrored to <html> as `data-crt` (off | soft | full) for the CSS glow rules
 * plus `--crt-i` (0..1) for continuous scaling of scanlines, vignette and glow.
 */

export const CRT_STORAGE_KEY = 'nucleonweb-crt';
export const DEFAULT_CRT = 50;
export const CRT_MIN = 0;
export const CRT_MAX = 100;

export type CrtBand = 'off' | 'soft' | 'full';

/** Values written by older builds that stored named levels. */
const LEGACY_LEVELS: Record<string, number> = {
  off: 0,
  soft: 35,
  full: 65,
};

export function clampCrt(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CRT;
  return Math.min(CRT_MAX, Math.max(CRT_MIN, Math.round(value)));
}

export function crtBand(value: number): CrtBand {
  const v = clampCrt(value);
  if (v <= 0) return 'off';
  return v <= 45 ? 'soft' : 'full';
}

export function getSavedCrt(): number {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(CRT_STORAGE_KEY);
      if (saved !== null) {
        const legacy = LEGACY_LEVELS[saved];
        if (legacy !== undefined) return legacy;
        const trimmed = saved.trim();
        if (trimmed !== '') {
          const parsed = Number(trimmed);
          if (Number.isFinite(parsed)) return clampCrt(parsed);
        }
      }
    }
  } catch {
    // Storage can be unavailable — fall back to the default.
  }
  return DEFAULT_CRT;
}

export function applyCrt(value: number): void {
  const v = clampCrt(value);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-crt', crtBand(v));
    root.style.setProperty('--crt-i', (v / 100).toFixed(2));
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CRT_STORAGE_KEY, String(v));
    }
  } catch {
    // Ignore persistence failures.
  }
}
