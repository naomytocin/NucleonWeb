import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  CRT_STORAGE_KEY,
  DEFAULT_CRT,
  applyCrt,
  clampCrt,
  crtBand,
  getSavedCrt,
} from './crt';

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-crt');
  document.documentElement.style.removeProperty('--crt-i');
});

afterEach(() => {
  localStorage.clear();
});

describe('crt settings', () => {
  it('clamps intensity to 0..100 and falls back for invalid numbers', () => {
    expect(clampCrt(-10)).toBe(0);
    expect(clampCrt(150)).toBe(100);
    expect(clampCrt(42.6)).toBe(43);
    expect(clampCrt(Number.NaN)).toBe(DEFAULT_CRT);
  });

  it('maps intensity to off / soft / full glow bands', () => {
    expect(crtBand(0)).toBe('off');
    expect(crtBand(1)).toBe('soft');
    expect(crtBand(45)).toBe('soft');
    expect(crtBand(46)).toBe('full');
    expect(crtBand(100)).toBe('full');
  });

  it('migrates legacy named levels and reads numeric values', () => {
    localStorage.setItem(CRT_STORAGE_KEY, 'off');
    expect(getSavedCrt()).toBe(0);
    localStorage.setItem(CRT_STORAGE_KEY, 'soft');
    expect(getSavedCrt()).toBe(35);
    localStorage.setItem(CRT_STORAGE_KEY, 'full');
    expect(getSavedCrt()).toBe(65);
    localStorage.setItem(CRT_STORAGE_KEY, '80');
    expect(getSavedCrt()).toBe(80);
    localStorage.setItem(CRT_STORAGE_KEY, 'garbage');
    expect(getSavedCrt()).toBe(DEFAULT_CRT);
    localStorage.removeItem(CRT_STORAGE_KEY);
    expect(getSavedCrt()).toBe(DEFAULT_CRT);
  });

  it('applyCrt sets data-crt, the --crt-i scale and persists the value', () => {
    applyCrt(30);
    expect(document.documentElement.getAttribute('data-crt')).toBe('soft');
    expect(document.documentElement.style.getPropertyValue('--crt-i')).toBe('0.30');
    expect(localStorage.getItem(CRT_STORAGE_KEY)).toBe('30');

    applyCrt(75);
    expect(document.documentElement.getAttribute('data-crt')).toBe('full');
    expect(document.documentElement.style.getPropertyValue('--crt-i')).toBe('0.75');
    expect(localStorage.getItem(CRT_STORAGE_KEY)).toBe('75');

    applyCrt(0);
    expect(document.documentElement.getAttribute('data-crt')).toBe('off');
    expect(document.documentElement.style.getPropertyValue('--crt-i')).toBe('0.00');
    expect(localStorage.getItem(CRT_STORAGE_KEY)).toBe('0');
  });
});
