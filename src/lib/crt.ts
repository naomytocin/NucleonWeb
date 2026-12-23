/**
 * CRT display-effect settings.
 *
 * `off`  — no CRT overlay or glow.
 * `soft` — light scanlines, vignette and phosphor glow.
 * `full` — stronger scanlines, vignette, grain, dust and glow (default).
 *
 * The active level is mirrored to `data-crt` on <html>, which drives the CSS
 * glow rules, and is passed to the WebGL CRTOverlay for shader intensity.
 */

export type CrtLevel = 'off' | 'soft' | 'full';

export const CRT_STORAGE_KEY = 'nucleonweb-crt';
export const DEFAULT_CRT: CrtLevel = 'full';

export interface CrtOption {
  id: CrtLevel;
  label: string;
}

export const CRT_OPTIONS: readonly CrtOption[] = [
  { id: 'off', label: 'Off' },
  { id: 'soft', label: 'Soft' },
  { id: 'full', label: 'Full' },
];

export function isCrtLevel(value: unknown): value is CrtLevel {
  return value === 'off' || value === 'soft' || value === 'full';
}

export function getSavedCrt(): CrtLevel {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(CRT_STORAGE_KEY);
      if (isCrtLevel(saved)) return saved;
    }
  } catch {
    // Storage can be unavailable — fall back to the default.
  }
  return DEFAULT_CRT;
}

export function applyCrt(level: CrtLevel): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-crt', level);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CRT_STORAGE_KEY, level);
    }
  } catch {
    // Ignore persistence failures.
  }
}
