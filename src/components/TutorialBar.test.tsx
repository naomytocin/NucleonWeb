import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import TutorialBar from './TutorialBar';

const baseProps = {
  step: 3,
  total: 10,
  instruction: 'Press the AZ-5 SCRAM button in SIUR to trip the reactor.',
  hint: 'AZ-5 drives every control rod into the core.',
  target: 'SIUR · AZ-5',
};

describe('TutorialBar', () => {
  it('shows the instruction, hint, target and a waiting status', () => {
    render(<TutorialBar {...baseProps} onNext={vi.fn()} onSkipStep={vi.fn()} />);
    expect(screen.getByTestId('tutorial-bar').getAttribute('data-step')).toBe('3');
    expect(screen.getByText(baseProps.instruction)).toBeTruthy();
    expect(screen.getByText(baseProps.hint)).toBeTruthy();
    expect(screen.getByText('SIUR · AZ-5')).toBeTruthy();
    expect(screen.getByTestId('tutorial-status').textContent).toContain('Your turn');
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('enables Next once the step is done and calls the action buttons', () => {
    const onNext = vi.fn();
    const onSkipStep = vi.fn();
    const onGoToTab = vi.fn();
    const onRestart = vi.fn();
    render(
      <TutorialBar
        {...baseProps}
        done
        tabLabel="COOLANT"
        onNext={onNext}
        onSkipStep={onSkipStep}
        onGoToTab={onGoToTab}
        onRestart={onRestart}
      />,
    );

    expect(screen.getByTestId('tutorial-status').textContent).toContain('Done');
    const next = screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement;
    expect(next.disabled).toBe(false);
    fireEvent.click(next);
    fireEvent.click(screen.getByRole('button', { name: 'Skip step' }));
    fireEvent.click(screen.getByRole('button', { name: 'Go to COOLANT' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restart' }));
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onSkipStep).toHaveBeenCalledTimes(1);
    expect(onGoToTab).toHaveBeenCalledTimes(1);
    expect(onRestart).toHaveBeenCalledTimes(1);
  });

  it('shows the completion screen with Restart and Close', () => {
    const onRestart = vi.fn();
    const onClose = vi.fn();
    render(<TutorialBar {...baseProps} step={10} finished onRestart={onRestart} onClose={onClose} />);
    expect(screen.getByText(/Tutorial complete/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Restart' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onRestart).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
