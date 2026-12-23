import type { JSX } from 'react';

/**
 * StateButton — compact flat toggle button for control-room panels.
 *
 * No outlines, no borders, no heavy chrome. Just a small, clean button with
 * a colored state dot. Red is reserved for emergency (AZ-5 / scram) only.
 *
 * States:
 *   • off            — neutral gray, dim
 *   • transitioning  — amber, pulsing
 *   • on             — green, solid
 *   • emergency      — red, slow pulse (AZ-5 / scram only)
 */
export type StateButtonState = 'off' | 'transitioning' | 'on' | 'emergency';

export interface StateButtonProps {
  label: string;
  commandedOn?: boolean;
  actualProgress?: number;
  state?: StateButtonState;
  onClick?: () => void;
  disabled?: boolean;
  'data-tutorial-target'?: string;
}

const BASE =
  'font-mono rounded px-2.5 py-1 text-[10px] transition-all duration-100 focus:outline-none focus:ring-0 cursor-pointer select-none inline-flex items-center justify-between gap-2 border min-h-[30px] leading-none whitespace-nowrap';
const OFF =
  'bg-bg2/40 text-fg4 border-[#504945] hover:border-[#7c6f64] hover:text-fg0 shadow-[inset_0_1px_0_rgba(251,241,199,0.08)]';
const TRANSITIONING =
  'bg-yellow/20 text-fg0 border-[#fabd2f] shadow-[0_0_10px_rgba(250,189,47,0.4)] amber-step-blink';
const ON =
  'bg-green/20 text-fg0 border-[#b8bb26]/70 shadow-[0_0_8px_rgba(184,187,38,0.3)]';
const EMERGENCY =
  'bg-red/20 text-fg0 border-[#fb4934]/70 shadow-[0_0_12px_rgba(251,73,52,0.4)] red-pulse';

const DOT_OFF = 'w-1.5 h-1.5 shrink-0 rounded-full bg-fg4 shadow-[0_0_4px_rgba(168,153,132,0.5)]';
const DOT_TRANSITIONING = 'w-1.5 h-1.5 shrink-0 rounded-full bg-yellow shadow-[0_0_5px_rgba(250,189,47,0.6)] amber-step-blink';
const DOT_ON = 'w-1.5 h-1.5 shrink-0 rounded-full bg-green shadow-[0_0_5px_rgba(184,187,38,0.6)]';
const DOT_EMERGENCY = 'w-1.5 h-1.5 shrink-0 rounded-full bg-red shadow-[0_0_6px_rgba(251,73,52,0.7)]';

const PRESS = 'active:scale-95 active:translate-y-[1px]';

const CSS = `
@keyframes amber-step-blink {
  0%, 49% { opacity: 1; }
  50%, 100% { opacity: 0.4; }
}
.amber-step-blink {
  animation: amber-step-blink 0.35s steps(1, end) infinite;
}
@keyframes red-pulse {
  0% { box-shadow: 0 0 8px rgba(251, 73, 52, 0.4); }
  100% { box-shadow: 0 0 16px rgba(251, 73, 52, 0.8); }
}
.red-pulse {
  animation: red-pulse 1.5s ease-in-out infinite alternate;
}
`;

function computeState(props: StateButtonProps): {
  dataState: StateButtonState;
  classes: string;
  dotClasses: string;
} {
  if (props.commandedOn !== undefined && props.actualProgress !== undefined) {
    const target = props.commandedOn ? 1 : 0;
    const isTransitioning = Math.abs(target - props.actualProgress) > 0.02;
    const isOn = props.commandedOn && props.actualProgress >= 0.98;

    const classes = isTransitioning
      ? TRANSITIONING
      : isOn
      ? ON
      : OFF;
    const dots = isTransitioning
      ? DOT_TRANSITIONING
      : isOn
      ? DOT_ON
      : DOT_OFF;

    return {
      dataState: isTransitioning ? 'transitioning' : isOn ? 'on' : 'off',
      classes,
      dotClasses: dots,
    };
  }

  const state = props.state ?? 'off';
  const isTransitioning = state === 'transitioning';
  const isOn = state === 'on';
  const isEmergency = state === 'emergency';

  const classes = isEmergency
    ? EMERGENCY
    : isTransitioning
    ? TRANSITIONING
    : isOn
    ? ON
    : OFF;

  const dots = isEmergency
    ? DOT_EMERGENCY
    : isTransitioning
    ? DOT_TRANSITIONING
    : isOn
    ? DOT_ON
    : DOT_OFF;

  return {
    dataState: isEmergency ? 'emergency' : state,
    classes,
    dotClasses: dots,
  };
}

export function StateButton({
  label,
  commandedOn,
  actualProgress,
  state,
  onClick,
  disabled = false,
  'data-tutorial-target': dataTutorialTarget,
}: StateButtonProps): JSX.Element {
  const { dataState, classes, dotClasses } = computeState({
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
          BASE,
          classes,
          PRESS,
          'disabled:opacity-50 disabled:cursor-not-allowed',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={onClick}
        disabled={disabled}
        data-state={dataState}
        data-tutorial-target={dataTutorialTarget}
      >
        <span className="flex-1 text-left truncate">{label}</span>
        <span aria-hidden="true" className={dotClasses} />
      </button>
      <style>{CSS}</style>
    </>
  );
}

export default StateButton;
