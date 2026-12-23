export type StateButtonState = 'off' | 'transitioning' | 'on';

export interface StateButtonProps {
  label: string;
  /** New API: whether the equipment is commanded on */
  commandedOn?: boolean;
  /** New API: actual progress 0..1 */
  actualProgress?: number;
  /** Legacy API: explicit state (deprecated, use commandedOn + actualProgress) */
  state?: StateButtonState;
  onClick?: () => void;
  disabled?: boolean;
  /** Extra classes for layout (for example `w-auto` in the header). */
  className?: string;
  /** Optional guided-tutorial spotlight key (see [data-tutorial] rules in index.css). */
  tutorial?: string;
}

interface ComputedState {
  dataState: StateButtonState;
  isLightSource: boolean;
}

function computeState(props: StateButtonProps): ComputedState {
  // New API: commandedOn + actualProgress
  if (props.commandedOn !== undefined && props.actualProgress !== undefined) {
    const target = props.commandedOn ? 1 : 0;
    const isTransitioning = Math.abs(target - props.actualProgress) > 0.02;
    const isOn = props.commandedOn && props.actualProgress >= 0.98;
    const dataState: StateButtonState = isTransitioning ? 'transitioning' : isOn ? 'on' : 'off';
    return { dataState, isLightSource: isOn || isTransitioning };
  }

  const state = props.state ?? 'off';
  return {
    dataState: state,
    isLightSource: state === 'on' || state === 'transitioning',
  };
}

/**
 * StateButton — flat, themeable equipment switch.
 *
 * OFF: neutral surface with muted text.
 * ON: success-tinted surface and border.
 * TRANSITIONING: warning-tinted surface with a blinking status dot.
 */
export function StateButton({
  label,
  commandedOn,
  actualProgress,
  state,
  onClick,
  disabled = false,
  className,
  tutorial,
}: StateButtonProps) {
  const { dataState, isLightSource } = computeState({
    label,
    commandedOn,
    actualProgress,
    state,
  });

  return (
    <button
      type="button"
      className={['state-btn', `state-btn--${dataState}`, className].filter(Boolean).join(' ')}
      onClick={onClick}
      disabled={disabled}
      data-state={dataState}
      data-light-source={isLightSource ? 'true' : undefined}
      data-tutorial={tutorial}
    >
      <span className="truncate">{label}</span>
      <span
        aria-hidden="true"
        className={[
          'state-dot',
          `state-dot--${dataState}`,
          dataState === 'transitioning' ? 'amber-step-blink' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      />
    </button>
  );
}

export default StateButton;
