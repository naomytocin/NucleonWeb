import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StateButton, type StateButtonState } from './StateButton';

const CASES: Array<{
  state: StateButtonState;
  buttonClass: string;
  dotClass: string;
  isLightSource: boolean;
}> = [
  {
    state: 'off',
    buttonClass: 'state-btn--off',
    dotClass: 'state-dot--off',
    isLightSource: false,
  },
  {
    state: 'transitioning',
    buttonClass: 'state-btn--transitioning',
    dotClass: 'state-dot--transitioning',
    isLightSource: true,
  },
  {
    state: 'on',
    buttonClass: 'state-btn--on',
    dotClass: 'state-dot--on',
    isLightSource: true,
  },
];

describe('StateButton', () => {
  it.each(CASES)('renders the $state state', (testCase) => {
    render(<StateButton label="Reactor Pump" state={testCase.state} />);

    const button = screen.getByRole('button', { name: 'Reactor Pump' });

    expect(button.getAttribute('data-state')).toBe(testCase.state);
    expect(button.classList.contains('state-btn')).toBe(true);
    expect(button.classList.contains(testCase.buttonClass)).toBe(true);

    expect(button.hasAttribute('data-light-source')).toBe(testCase.isLightSource);

    const dot = button.querySelector('span[aria-hidden="true"]');
    expect(dot).not.toBeNull();
    expect(dot?.classList.contains('state-dot')).toBe(true);
    expect(dot?.classList.contains(testCase.dotClass)).toBe(true);
    expect(dot?.classList.contains('amber-step-blink')).toBe(testCase.state === 'transitioning');
  });

  it('derives state from commandedOn + actualProgress', () => {
    const { rerender } = render(<StateButton label="Pump" commandedOn actualProgress={1} />);
    expect(screen.getByRole('button').getAttribute('data-state')).toBe('on');

    rerender(<StateButton label="Pump" commandedOn actualProgress={0.5} />);
    expect(screen.getByRole('button').getAttribute('data-state')).toBe('transitioning');

    rerender(<StateButton label="Pump" commandedOn={false} actualProgress={0} />);
    expect(screen.getByRole('button').getAttribute('data-state')).toBe('off');
  });
});
