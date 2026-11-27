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
      className="h-14 shrink-0 min-w-0 flex items-center gap-3 px-2 py-1.5 rounded border border-zinc-800 bg-zinc-950"
      role="region"
      aria-label="Guided tutorial"
      data-testid="tutorial-bar"
      data-step={step}
      data-total-steps={total}
    >
      {/* step bar */}
      <span className="shrink-0 font-mono text-[10px] tracking-widest text-zinc-300 tabular-nums">
        Step {step} / {total}
      </span>

      {/* target badge */}
      {target && (
        <span className="shrink-0 px-2 py-0.5 text-[10px] font-mono text-amber-300 bg-amber-950/50 border border-amber-500/30 rounded">
          {target.toUpperCase()}
        </span>
      )}

      {/* instruction */}
      <p className="flex-1 min-w-0 text-xs font-mono text-zinc-200 leading-snug line-clamp-2">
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
