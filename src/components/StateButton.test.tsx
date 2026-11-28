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
      'border-gray-500/60',
      'bg-gray-800/40',
      'text-gray-300',
      'shadow-[0_0_8px_rgba(0,0,0,0.4)]',
    ],
    dotClasses: [
      'inline-block',
      'w-2',
      'h-2',
      'rounded-full',
      'bg-gray-500',
      'shadow-[0_0_5px_rgba(168,153,132,0.5)]',
    ],
    isLightSource: false,
  },
  {
    state: 'transitioning',
    stateClasses: [
      'border-yellow-400',
      'bg-yellow-900/70',
      'text-gray-900',
      'shadow-[0_0_14px_rgba(250,204,21,0.5)]',
      'amber-step-blink',
    ],
    dotClasses: [
      'inline-block',
      'w-2',
      'h-2',
      'rounded-full',
      'bg-yellow-400',
      'shadow-[0_0_6px_rgba(250,204,21,0.6)]',
    ],
    isLightSource: true,
  },
  {
    state: 'on',
    stateClasses: [
      'border-green-400/75',
      'bg-green-900/55',
      'text-gray-900',
      'shadow-[0_0_12px_rgba(184,187,38,0.35)]',
    ],
    dotClasses: [
      'inline-block',
      'w-2',
      'h-2',
      'rounded-full',
      'bg-green-400',
      'shadow-[0_0_6px_rgba(184,187,38,0.6)]',
    ],
    isLightSource: true,
  },
  {
    state: 'emergency',
    stateClasses: [
      'border-red-500',
      'bg-red-900/70',
      'text-gray-900',
      'shadow-[0_0_16px_rgba(251,73,52,0.55)]',
      'red-pulse',
    ],
    dotClasses: [
      'inline-block',
      'w-2',
      'h-2',
      'rounded-full',
      'bg-red-500',
      'shadow-[0_0_8px_rgba(251,73,52,0.7)]',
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
    expect(style).toContain('@keyframes red-pulse');
    expect(style).toContain('animation: red-pulse 1.5s ease-in-out infinite alternate;');
  });
});
