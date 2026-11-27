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
}

const BASE_CLASSES =
  'font-mono border rounded px-4 py-2 text-sm transition-all focus:outline-none focus:ring-2 cursor-pointer';

const OFF_CLASSES =
  'border-red-500/70 bg-red-950/60 text-red-200 shadow-[0_0_10px_rgba(239,68,68,0.22)]';
const TRANSITIONING_CLASSES =
  'border-amber-400 bg-amber-950/80 text-amber-200 shadow-[0_0_14px_rgba(250,204,21,0.5)] amber-step-blink';
const ON_CLASSES =
  'border-emerald-400/75 bg-emerald-950/60 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.32)]';

const PRESS_CLASSES =
  'active:translate-y-[1.5px] active:scale-[0.985] active:shadow-[inset_0_2px_4px_rgba(0,0,0,0.8)] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_2px_6px_rgba(0,0,0,0.6)] transition-all duration-75';

const DOT_OFF_CLASSES =
  'inline-block w-2 h-2 rounded-full bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.6)]';
const DOT_TRANSITIONING_CLASSES =
  'inline-block w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(250,204,21,0.6)]';
const DOT_ON_CLASSES =
  'inline-block w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.6)]';

const AMBER_STEP_BLINK_CSS = `
@keyframes amber-step-blink {
  0%, 49% { opacity: 1; }
  50%, 100% { opacity: 0.2; }
}

.amber-step-blink {
  animation: amber-step-blink 0.35s steps(1, end) infinite;
}
`;

function computeState(props: StateButtonProps): {
  isOn: boolean;
  isOff: boolean;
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

    const stateClasses = isTransitioning
      ? TRANSITIONING_CLASSES
      : isOn
      ? ON_CLASSES
      : OFF_CLASSES;

    const dotClasses = isTransitioning
      ? DOT_TRANSITIONING_CLASSES
      : isOn
      ? DOT_ON_CLASSES
      : DOT_OFF_CLASSES;

    return {
      isOn,
      isOff,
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

  const stateClasses = isTransitioning
    ? TRANSITIONING_CLASSES
    : isOn
    ? ON_CLASSES
    : OFF_CLASSES;

  const dotClasses = isTransitioning
    ? DOT_TRANSITIONING_CLASSES
    : isOn
    ? DOT_ON_CLASSES
    : DOT_OFF_CLASSES;

  return {
    isOn,
    isOff,
    dataState: state,
    isLightSource: isOn || isTransitioning,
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
}: StateButtonProps) {
  const { dataState, isLightSource, stateClasses, dotClasses } = computeState({
    label,
    commandedOn,
    actualProgress,
    state,
  });

  return (
    <>
      <button
        type="button"
        className={[
          BASE_CLASSES,
          'inline-flex items-center justify-between gap-3',
          stateClasses,
          PRESS_CLASSES,
          'disabled:cursor-not-allowed disabled:opacity-50',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={onClick}
        disabled={disabled}
        data-state={dataState}
        data-light-source={isLightSource ? 'true' : undefined}
      >
        <span>{label}</span>
        <span aria-hidden="true" className={dotClasses} />
      </button>
      <style>{AMBER_STEP_BLINK_CSS}</style>
    </>
  );
}

export default StateButton;