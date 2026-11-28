import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StateButton, type StateButtonState } from './StateButton';

const BASE_CLASSES = [
  'font-mono',
  'rounded',
  'px-2.5',
  'py-1',
  'text-[10px]',
  'transition-all',
  'duration-100',
  'focus:outline-none',
  'focus:ring-0',
  'cursor-pointer',
  'select-none',
];

const CASES: Array<{
  state: StateButtonState;
  stateClasses: string[];
  dotClasses: string[];
}> = [
  {
    state: 'off',
    stateClasses: [
      'bg-bg2/40',
      'text-fg4',
      'shadow-[inset_0_1px_0_rgba(251,241,199,0.08)]',
    ],
    dotClasses: [
      'w-1.5',
      'h-1.5',
      'rounded-full',
      'bg-fg4',
      'shadow-[0_0_4px_rgba(168,153,132,0.5)]',
    ],
  },
  {
    state: 'transitioning',
    stateClasses: [
      'bg-yellow/20',
      'text-fg0',
      'shadow-[0_0_10px_rgba(250,189,47,0.4)]',
      'amber-step-blink',
    ],
    dotClasses: [
      'w-1.5',
      'h-1.5',
      'rounded-full',
      'bg-yellow',
      'shadow-[0_0_5px_rgba(250,189,47,0.6)]',
      'amber-step-blink',
    ],
  },
  {
    state: 'on',
    stateClasses: [
      'bg-green/20',
      'text-fg0',
      'shadow-[0_0_8px_rgba(184,187,38,0.3)]',
    ],
    dotClasses: [
      'w-1.5',
      'h-1.5',
      'rounded-full',
      'bg-green',
      'shadow-[0_0_5px_rgba(184,187,38,0.6)]',
    ],
  },
  {
    state: 'emergency',
    stateClasses: [
      'bg-red/20',
      'text-fg0',
      'shadow-[0_0_12px_rgba(251,73,52,0.4)]',
      'red-pulse',
    ],
    dotClasses: [
      'w-1.5',
      'h-1.5',
      'rounded-full',
      'bg-red',
      'shadow-[0_0_6px_rgba(251,73,52,0.7)]',
    ],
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

    const dot = button.querySelector('span[aria-hidden="true"]');
    expect(dot).not.toBeNull();

    for (const className of testCase.dotClasses) {
      expect(dot?.classList.contains(className)).toBe(true);
    }

    const style = container.querySelector('style')?.textContent ?? '';
    expect(style).toContain('@keyframes amber-step-blink');
    expect(style).toContain('0%, 49% { opacity: 1; }');
    expect(style).toContain('50%, 100% { opacity: 0.4; }');
    expect(style).toContain(
      'animation: amber-step-blink 0.35s steps(1, end) infinite;',
    );
    expect(style).toContain('@keyframes red-pulse');
    expect(style).toContain('animation: red-pulse 1.5s ease-in-out infinite alternate;');
  });
});
