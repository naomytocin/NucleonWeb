import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StateButton, type StateButtonState } from './StateButton';

const BASE_CLASSES = [
  'font-mono',
  'border',
  'rounded',
  'px-4',
  'py-2',
  'text-sm',
  'transition-all',
  'focus:outline-none',
  'focus:ring-2',
];

const CASES: Array<{
  state: StateButtonState;
  stateClasses: string[];
  dotClasses: string[];
  isLightSource: boolean;
}> = [
  {
    state: 'off',
    stateClasses: [
      'border-red-500/70',
      'bg-red-950/60',
      'text-red-200',
      'shadow-[0_0_10px_rgba(239,68,68,0.22)]',
    ],
    dotClasses: [
      'inline-block',
      'w-2',
      'h-2',
      'rounded-full',
      'bg-red-500',
      'shadow-[0_0_6px_rgba(239,68,68,0.6)]',
    ],
    isLightSource: false,
  },
  {
    state: 'transitioning',
    stateClasses: [
      'border-amber-400',
      'bg-amber-950/80',
      'text-amber-200',
      'shadow-[0_0_14px_rgba(250,204,21,0.5)]',
      'amber-step-blink',
    ],
    dotClasses: [
      'inline-block',
      'w-2',
      'h-2',
      'rounded-full',
      'bg-amber-400',
      'shadow-[0_0_6px_rgba(250,204,21,0.6)]',
    ],
    isLightSource: true,
  },
  {
    state: 'on',
    stateClasses: [
      'border-emerald-400/75',
      'bg-emerald-950/60',
      'text-emerald-200',
      'shadow-[0_0_12px_rgba(16,185,129,0.32)]',
    ],
    dotClasses: [
      'inline-block',
      'w-2',
      'h-2',
      'rounded-full',
      'bg-emerald-400',
      'shadow-[0_0_6px_rgba(16,185,129,0.6)]',
    ],
    isLightSource: true,
  },
];

describe('StateButton', () => {
  it.each(CASES)('renders the $state state', (testCase) => {
    const { container } = render(
      <StateButton label="Reactor Pump" state={testCase.state} />,
    );

    const button = screen.getByRole('button', { name: 'Reactor Pump' });

    expect(button.getAttribute('data-state')).toBe(testCase.state);

    for (const className of [...BASE_CLASSES, ...testCase.stateClasses]) {
      expect(button.classList.contains(className)).toBe(true);
    }

    expect(button.hasAttribute('data-light-source')).toBe(
      testCase.isLightSource,
    );

    const dot = button.querySelector('span[aria-hidden="true"]');
    expect(dot).not.toBeNull();

    for (const className of testCase.dotClasses) {
      expect(dot?.classList.contains(className)).toBe(true);
    }

    const style = container.querySelector('style')?.textContent ?? '';
    expect(style).toContain('@keyframes amber-step-blink');
    expect(style).toContain('0%, 49% { opacity: 1; }');
    expect(style).toContain('50%, 100% { opacity: 0.2; }');
    expect(style).toContain(
      'animation: amber-step-blink 0.35s steps(1, end) infinite;',
    );
  });
});
