export type StateButtonState = 'off' | 'transitioning' | 'on';

export interface StateButtonProps {
  label: string;
  state: StateButtonState;
  onClick?: () => void;
  disabled?: boolean;
}

const BASE_CLASSES =
  'font-mono border rounded px-4 py-2 text-sm transition-all focus:outline-none focus:ring-2';

const STATE_CLASSES: Record<StateButtonState, string> = {
  off: 'border-red-500/70 bg-red-950/60 text-red-200 shadow-[0_0_10px_rgba(239,68,68,0.22)]',
  transitioning:
    'border-amber-400 bg-amber-950/80 text-amber-200 shadow-[0_0_14px_rgba(250,204,21,0.5)]',
  on: 'border-emerald-400/75 bg-emerald-950/60 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.32)]',
};

const DOT_CLASSES: Record<StateButtonState, string> = {
  off: 'inline-block w-2 h-2 rounded-full bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.6)]',
  transitioning:
    'inline-block w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(250,204,21,0.6)]',
  on: 'inline-block w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.6)]',
};

const AMBER_STEP_BLINK_CSS = `
@keyframes amber-step-blink {
  0%, 49% { opacity: 1; }
  50%, 100% { opacity: 0.2; }
}

.amber-step-blink {
  animation: amber-step-blink 0.4s steps(1, end) infinite;
}
`;

export function StateButton({
  label,
  state,
  onClick,
  disabled = false,
}: StateButtonProps) {
  const isLightSource = state === 'on' || state === 'transitioning';

  return (
    <>
      <button
        type="button"
        className={[
          BASE_CLASSES,
          'inline-flex items-center justify-between gap-3',
          STATE_CLASSES[state],
          state === 'transitioning' ? 'amber-step-blink' : '',
          'disabled:cursor-not-allowed disabled:opacity-50',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={onClick}
        disabled={disabled}
        data-state={state}
        data-light-source={isLightSource ? 'true' : undefined}
      >
        <span>{label}</span>
        <span aria-hidden="true" className={DOT_CLASSES[state]} />
      </button>
      <style>{AMBER_STEP_BLINK_CSS}</style>
    </>
  );
}

export default StateButton;
