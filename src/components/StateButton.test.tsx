import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StateButton, type StateButtonState } from './StateButton';

describe('StateButton', () => {
  it('renders the off state', () => {
    const { container } = render(
      <StateButton label="Reactor Pump" state="off" />,
    );

    const button = screen.getByRole('button', { name: 'Reactor Pump' });

    expect(button.getAttribute('data-state')).toBe('off');
    expect(button.getAttribute('class')).toContain('btn-state-off');
    expect(button.hasAttribute('data-light-source')).toBe(false);

    const dot = button.querySelector('span[aria-hidden="true"]');
    expect(dot).not.toBeNull();
    expect(dot?.getAttribute('class')).toContain('status-dot-off');
  });

  it('renders the transitioning state', () => {
    const { container } = render(
      <StateButton label="Reactor Pump" state="transitioning" />,
    );

    const button = screen.getByRole('button', { name: 'Reactor Pump' });

    expect(button.getAttribute('data-state')).toBe('transitioning');
    expect(button.getAttribute('class')).toContain('btn-state-transitioning');
    expect(button.hasAttribute('data-light-source')).toBe(true);

    const dot = button.querySelector('span[aria-hidden="true"]');
    expect(dot).not.toBeNull();
    expect(dot?.getAttribute('class')).toContain('status-dot-transitioning');
  });

  it('renders the on state', () => {
    const { container } = render(
      <StateButton label="Reactor Pump" state="on" />,
    );

    const button = screen.getByRole('button', { name: 'Reactor Pump' });

    expect(button.getAttribute('data-state')).toBe('on');
    expect(button.getAttribute('class')).toContain('btn-state-on');
    expect(button.hasAttribute('data-light-source')).toBe(true);

    const dot = button.querySelector('span[aria-hidden="true"]');
    expect(dot).not.toBeNull();
    expect(dot?.getAttribute('class')).toContain('status-dot-on');
  });

  it('renders the critical state', () => {
    const { container } = render(
      <StateButton label="AZ-5 SCRAM" state="critical" />,
    );

    const button = screen.getByRole('button', { name: 'AZ-5 SCRAM' });

    expect(button.getAttribute('data-state')).toBe('critical');
    expect(button.getAttribute('class')).toContain('btn-state-critical');
    expect(button.hasAttribute('data-light-source')).toBe(true);
  });

  it('renders with commandedOn + actualProgress API', () => {
    const { container } = render(
      <StateButton label="MCP 1" commandedOn={true} actualProgress={0.5} />,
    );

    const button = screen.getByRole('button', { name: 'MCP 1' });

    expect(button.getAttribute('data-state')).toBe('transitioning');
    expect(button.getAttribute('class')).toContain('btn-state-transitioning');
  });

  it('renders as fully on when commandedOn and actualProgress >= 0.98', () => {
    const { container } = render(
      <StateButton label="MCP 1" commandedOn={true} actualProgress={1} />,
    );

    const button = screen.getByRole('button', { name: 'MCP 1' });

    expect(button.getAttribute('data-state')).toBe('on');
    expect(button.getAttribute('class')).toContain('btn-state-on');
  });

  it('renders as fully off when commandedOn false and actualProgress <= 0.02', () => {
    const { container } = render(
      <StateButton label="MCP 1" commandedOn={false} actualProgress={0} />,
    );

    const button = screen.getByRole('button', { name: 'MCP 1' });

    expect(button.getAttribute('data-state')).toBe('off');
    expect(button.getAttribute('class')).toContain('btn-state-off');
  });

  it('includes amber-step-blink animation in style', () => {
    render(<StateButton label="Test" state="transitioning" />);

    const style = document.querySelector('style')?.textContent ?? '';
    expect(style).toContain('@keyframes amber-step-blink');
    expect(style).toContain('animation: amber-step-blink');
  });

  it('handles disabled state', () => {
    const { container } = render(
      <StateButton label="Test" state="on" disabled={true} />,
    );

    const button = screen.getByRole('button', { name: 'Test' });
    expect(button).toBeDisabled();
  });

  it('calls onClick when clicked', () => {
    const handleClick = vi.fn();
    render(<StateButton label="Test" state="off" onClick={handleClick} />);

    const button = screen.getByRole('button', { name: 'Test' });
    button.click();
    expect(handleClick).toHaveBeenCalledTimes(1);
  });
});