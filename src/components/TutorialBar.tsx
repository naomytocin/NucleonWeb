import type { JSX } from 'react';

/**
 * TutorialBar — docked guided tutorial footer for the RBMK-1000 control room.
 *
 * Shows step progress, a target badge, the current instruction, and
 * Skip / Next controls. Stateless — the parent owns `step` and receives
 * `onNext` / `onSkip`.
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
      className="shrink-0 min-h-[46px] min-w-0 flex items-center gap-3 px-3 py-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)]"
      role="region"
      aria-label="Guided tutorial"
      data-testid="tutorial-bar"
      data-step={step}
      data-total-steps={total}
    >
      {/* step counter */}
      <span className="shrink-0 font-mono text-[10px] font-semibold tracking-[0.12em] text-[var(--fg-muted)] tabular-nums">
        STEP {step}/{total}
      </span>

      {/* progress segments */}
      <div className="shrink-0 flex items-center gap-1" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={[
              'h-1 w-3 rounded-full',
              i + 1 < step ? 'bg-[var(--ok)]' : i + 1 === step ? 'bg-[var(--accent)]' : 'bg-[var(--surface2)]',
            ].join(' ')}
          />
        ))}
      </div>

      {/* target badge */}
      {target && (
        <span className="shrink-0 px-1.5 py-0.5 text-[9px] font-mono font-semibold uppercase tracking-wider text-[var(--fg-muted)] bg-[var(--bg2)] border border-[var(--border)] rounded-[3px]">
          {target.toUpperCase()}
        </span>
      )}

      {/* instruction */}
      <p className="flex-1 min-w-0 text-[11.5px] text-[var(--fg)] leading-snug line-clamp-2">
        {instruction}
      </p>

      {/* controls */}
      <div className="shrink-0 flex items-center gap-1.5">
        <button type="button" className="chip-btn" onClick={onSkip} disabled={!onSkip}>
          Skip
        </button>
        <button type="button" className="chip-btn chip-btn--accent" onClick={onNext} disabled={!onNext || step >= total}>
          Next
        </button>
      </div>
    </footer>
  );
}
