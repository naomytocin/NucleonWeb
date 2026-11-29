export type StateButtonState = 'off' | 'transitioning' | 'on' | 'critical';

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
  /** Button variant for specialized styling */
  variant?: 'default' | 'mushroom' | 'pill' | 'speed' | 'compact';
  /** Custom className */
  className?: string;
  /** Show status dot */
  showDot?: boolean;
  /** Tooltip text */
  title?: string;
}

const BASE_CLASSES =
  'font-mono font-medium transition-all focus:outline-none focus:ring-2 cursor-pointer select-none';

const PRESS_CLASSES =
  'active:translate-y-[1px] active:scale-[0.99] active:shadow-[inset_0_2px_8px_rgba(0,0,0,0.6)] transition-all duration-75';

function computeState(props: StateButtonProps): {
  isOn: boolean;
  isOff: boolean;
  isTransitioning: boolean;
  isCritical: boolean;
  dataState: StateButtonState;
  isLightSource: boolean;
  stateClasses: string;
  dotClasses: string;
} {
  // New API: commandedOn + actualProgress
  if (props.commandedOn !== undefined && props.actualProgress !== undefined) {
    const target = props.commandedOn ? 1 : 0;
    const isTransitioning = Math.abs(target - props.actualProgress) > 0.02;
    const isOn = props.commandedOn && props.actualProgress >= 0.98;
    const isOff = !props.commandedOn && props.actualProgress <= 0.02;

    let stateClasses: string;
    let dotClasses: string;

    if (isTransitioning) {
      stateClasses = 'btn-state-transitioning';
      dotClasses = 'status-dot status-dot-transitioning';
    } else if (isOn) {
      stateClasses = 'btn-state-on';
      dotClasses = 'status-dot status-dot-on';
    } else {
      stateClasses = 'btn-state-off';
      dotClasses = 'status-dot status-dot-off';
    }

    return {
      isOn,
      isOff,
      isTransitioning,
      isCritical: false,
      dataState: isTransitioning ? 'transitioning' : isOn ? 'on' : 'off',
      isLightSource: isOn || isTransitioning,
      stateClasses,
      dotClasses,
    };
  }

  // Legacy API: explicit state
  const state = props.state ?? 'off';
  const isTransitioning = state === 'transitioning';
  const isOn = state === 'on';
  const isOff = state === 'off';
  const isCritical = state === 'critical';

  let stateClasses: string;
  let dotClasses: string;

  if (isCritical) {
    stateClasses = 'btn-state-critical';
    dotClasses = 'status-dot status-dot-off'; // Critical uses custom indicator
  } else if (isTransitioning) {
    stateClasses = 'btn-state-transitioning';
    dotClasses = 'status-dot status-dot-transitioning';
  } else if (isOn) {
    stateClasses = 'btn-state-on';
    dotClasses = 'status-dot status-dot-on';
  } else {
    stateClasses = 'btn-state-off';
    dotClasses = 'status-dot status-dot-off';
  }

  return {
    isOn,
    isOff,
    isTransitioning,
    isCritical,
    dataState: state,
    isLightSource: isOn || isTransitioning || isCritical,
    stateClasses,
    dotClasses,
  };
}

export function StateButton({
  label,
  commandedOn,
  actualProgress,
  state,
  onClick,
  disabled = false,
  variant = 'default',
  className = '',
  showDot = true,
  title,
}: StateButtonProps) {
  const {
    dataState,
    isLightSource,
    stateClasses,
    dotClasses,
    isCritical,
    isTransitioning,
  } = computeState({ label, commandedOn, actualProgress, state });

  // Variant-specific base classes
  const variantClasses = (() => {
    switch (variant) {
      case 'mushroom':
        return 'btn-mushroom';
      case 'pill':
        return 'btn-pill btn-pill-ack';
      case 'speed':
        return ''; // Handled separately
      case 'compact':
        return 'btn-industrial px-3 py-1.5 text-xs gap-1.5';
      default:
        return 'btn-industrial';
    }
  })();

  const variantPressClasses = variant === 'mushroom' ? '' : PRESS_CLASSES;

  const buttonClasses = [
    BASE_CLASSES,
    variantClasses,
    variantPressClasses,
    stateClasses,
    className,
    disabled ? 'disabled:cursor-not-allowed disabled:opacity-50' : '',
  ]
    .filter(Boolean)
    .join(' ');

  // Mushroom button renders differently
  if (variant === 'mushroom') {
    const mushroomClasses = [
      'btn-mushroom',
      isCritical || (isTransitioning && commandedOn) ? 'latched' : '',
      disabled ? 'opacity-50 cursor-not-allowed' : '',
      className,
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <>
        <div
          className={mushroomClasses}
          data-testid="az5-mushroom"
          data-latched={isCritical || (isTransitioning && commandedOn) ? 'true' : 'false'}
          data-light-source={isLightSource ? 'true' : undefined}
          role="button"
          aria-pressed={isCritical || isOn}
          aria-disabled={disabled}
          tabIndex={disabled ? -1 : 0}
          onClick={disabled ? undefined : onClick}
          onKeyDown={(e) => {
            if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              onClick?.();
            }
          }}
          title={title}
        >
          <StateButton
            label={label}
            state={isCritical ? 'critical' : isTransitioning ? 'transitioning' : isOn ? 'on' : 'off'}
            variant="compact"
            disabled={disabled}
            showDot={false}
          />
        </div>
        <style>{AMBER_STEP_BLINK_CSS}</style>
      </>
    );
  }

  // Pill button
  if (variant === 'pill') {
    return (
      <>
        <button
          type="button"
          className={buttonClasses}
          onClick={onClick}
          disabled={disabled}
          data-state={dataState}
          data-light-source={isLightSource ? 'true' : undefined}
          title={title}
        >
          <span>{label}</span>
        </button>
        <style>{AMBER_STEP_BLINK_CSS}</style>
      </>
    );
  }

  // Standard button
  return (
    <>
      <button
        type="button"
        className={buttonClasses}
        onClick={onClick}
        disabled={disabled}
        data-state={dataState}
        data-light-source={isLightSource ? 'true' : undefined}
        title={title}
      >
        <span>{label}</span>
        {showDot && <span aria-hidden="true" className={dotClasses} />}
      </button>
      <style>{AMBER_STEP_BLINK_CSS}</style>
    </>
  );
}

const AMBER_STEP_BLINK_CSS = `
@keyframes amber-step-blink {
  0%, 49% { opacity: 1; }
  50%, 100% { opacity: 0.2; }
}

.amber-step-blink {
  animation: amber-step-blink 0.8s ease-in-out infinite;
}
`;

export default StateButton;