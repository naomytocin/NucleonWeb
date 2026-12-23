/**
 * Theme registry for NucleonWeb.
 *
 * Themes are applied by setting `data-theme` on `<html>`; every component
 * reads its colors from the CSS custom properties defined in `index.css`.
 * The Flexoki pair is the default; Gruvbox is kept as an alternate palette.
 */

export type ThemeId = 'flexoki-dark' | 'flexoki-light' | 'gruvbox-dark' | 'gruvbox-light';

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  family: string;
  mode: 'dark' | 'light';
  /** Four swatches shown on the theme card: canvas, surface, text, accent. */
  swatch: {
    bg: string;
    surface: string;
    fg: string;
    accent: string;
  };
}

export const THEMES: readonly ThemeDefinition[] = [
  {
    id: 'flexoki-dark',
    label: 'Flexoki Dark',
    family: 'Flexoki',
    mode: 'dark',
    swatch: { bg: '#050505', surface: '#111110', fg: '#cecdc3', accent: '#da702c' },
  },
  {
    id: 'flexoki-light',
    label: 'Flexoki Light',
    family: 'Flexoki',
    mode: 'light',
    swatch: { bg: '#fffcf0', surface: '#f2f0e5', fg: '#403e3c', accent: '#bc5215' },
  },
  {
    id: 'gruvbox-dark',
    label: 'Gruvbox Dark',
    family: 'Gruvbox',
    mode: 'dark',
    swatch: { bg: '#1d2021', surface: '#282828', fg: '#ebdbb2', accent: '#fe8019' },
  },
  {
    id: 'gruvbox-light',
    label: 'Gruvbox Light',
    family: 'Gruvbox',
    mode: 'light',
    swatch: { bg: '#fbf1c7', surface: '#f2e5bc', fg: '#3c3836', accent: '#af3a03' },
  },
];

export const THEME_STORAGE_KEY = 'nucleonweb-theme';
export const DEFAULT_THEME: ThemeId = 'flexoki-dark';

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && THEMES.some((theme) => theme.id === value);
}

export function getSavedTheme(): ThemeId {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (isThemeId(saved)) return saved;
    }
  } catch {
    // Storage can be unavailable (private mode, sandboxed frames) — fall back.
  }
  return DEFAULT_THEME;
}

export function applyTheme(id: ThemeId): void {
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-theme', id);
    root.style.colorScheme = id.endsWith('light') ? 'light' : 'dark';
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, id);
    }
  } catch {
    // Ignore persistence failures.
  }
}
