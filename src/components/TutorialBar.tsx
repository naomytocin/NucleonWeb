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
  const progress = (step / total) * 100;

  return (
    <footer
      className="h-16 shrink-0 min-w-0 flex items-center gap-4 px-4 py-2 panel animate-slide-up"
      role="region"
      aria-label="Guided tutorial"
      data-testid="tutorial-bar"
      data-step={step}
      data-total-steps={total}
    >
      {/* Progress bar */}
      <div className="shrink-0 w-32 relative" aria-hidden="true">
        <div className="progress-track">
          <div
            className="progress-fill progress-fill-emerald"
            style={{ width: `${progress}%` }}
            role="progressbar"
            aria-valuenow={step}
            aria-valuemin={1}
            aria-valuemax={total}
          />
        </div>
      </div>

      {/* Step indicator */}
      <span className="shrink-0 font-mono text-[10px] tracking-widest text-[var(--color-text-dim)] tabular-nums">
        Step {step} / {total}
      </span>

      {/* Target badge */}
      {target && (
        <span className="shrink-0 px-2.5 py-1 text-[10px] font-mono text-[var(--color-warning)] bg-[var(--color-warning-dim)] border border-[var(--color-warning)]/30 rounded">
          {target.toUpperCase()}
        </span>
      )}

      {/* Instruction */}
      <p className="flex-1 min-w-0 text-sm font-mono text-[var(--color-text)] leading-snug line-clamp-2">
        {instruction}
      </p>

      {/* Controls */}
      <div className="shrink-0 flex items-center gap-2">
        <StateButton
          label="Next"
          state="on"
          onClick={onNext}
          disabled={!onNext}
          variant="compact"
        />
        <StateButton
          label="Skip"
          state="off"
          onClick={onSkip}
          disabled={!onSkip}
          variant="compact"
        />
      </div>
    </footer>
  );
}