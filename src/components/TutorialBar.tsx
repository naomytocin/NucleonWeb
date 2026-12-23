import type { JSX } from 'react';
import StateButton from './StateButton';

/**
 * TutorialBar — Docked Guided Tutorial footer for the RBMK-1000 control room.
 *
 * STUB footer. h-14 shrink-0 strip showing a step bar ("Step X / Y"), the
 * current instruction text, and Next / Skip controls (StateButton). Stateless —
 * the parent owns `step` and receives `onNext` / `onSkip`.
 */

export interface TutorialBarProps {
  /** Current step number (1-based). */
  step: number;
  /** Total number of steps. */
  total: number;
  /** Instruction text for the current step. */
  instruction: string;
  /** Target element/badge identifier for the current step. */
  target?: string;
  /** Advance to the next step. */
  onNext?: () => void;
  /** Skip the tutorial. */
  onSkip?: () => void;
}

export default function TutorialBar({
  step,
  total,
  instruction,
  target,
  onNext,
  onSkip,
}: TutorialBarProps): JSX.Element {
  return (
    <footer
      className="h-12 shrink-0 min-w-0 flex items-center gap-2.5 px-3 py-1 rounded-lg border border-[#504945] bg-[#282828] shadow-[inset_0_1px_0_rgba(251,241,199,0.05)]"
      role="region"
      aria-label="Guided tutorial"
      data-testid="tutorial-bar"
      data-step={step}
      data-total-steps={total}
    >
      {/* step bar */}
      <span className="shrink-0 font-mono text-[10px] tracking-[0.16em] text-[#fabd2f] tabular-nums">
        STEP {step} / {total}
      </span>

      {/* target badge */}
      {target && (
        <span className="shrink-0 px-1.5 py-0.5 text-[9px] font-mono tracking-wider text-[#fabd2f] bg-[#fabd2f]/10 border border-[#fabd2f]/30 rounded">
          {target.toUpperCase()}
        </span>
      )}

      {/* instruction */}
      <p className="flex-1 min-w-0 text-[11px] font-mono text-[#ebdbb2] leading-snug line-clamp-2">
        {instruction}
      </p>

      {/* controls */}
      <div className="shrink-0 flex items-center gap-1.5">
        <StateButton label="Next" state="on" onClick={onNext} disabled={!onNext} />
        <StateButton label="Skip" state="off" onClick={onSkip} disabled={!onSkip} />
      </div>
    </footer>
  );
}
