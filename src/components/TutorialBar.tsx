import type { JSX } from 'react';

/**
 * TutorialBar — docked interactive tutorial footer for the RBMK-1000 console.
 *
 * Shows step progress, the target badge, the current instruction with a hint,
 * and a live "Your turn" / "Done" status. Next stays disabled until the learner
 * has performed the step's action on the console. Also offers Restart,
 * Skip step, a "Go to <tab>" shortcut when the target is on another tab, and
 * a completion screen with Restart / Close. Stateless — the parent owns the
 * step state and callbacks.
 */
export interface TutorialBarProps {
  /** Current step number (1-based). */
  step: number;
  /** Total number of steps. */
  total: number;
  /** Instruction text for the current step. */
  instruction: string;
  /** Short explanation of why the step matters. */
  hint?: string;
  /** Target element/badge identifier for the current step. */
  target?: string;
  /** The learner has completed the current step's action. */
  done?: boolean;
  /** The whole tutorial is complete. */
  finished?: boolean;
  /** Station tab to offer as a shortcut when the target is not on screen. */
  tabLabel?: string;
  onGoToTab?: () => void;
  onNext?: () => void;
  onSkipStep?: () => void;
  onRestart?: () => void;
  onClose?: () => void;
}

export default function TutorialBar({
  step,
  total,
  instruction,
  hint,
  target,
  done = false,
  finished = false,
  tabLabel,
  onGoToTab,
  onNext,
  onSkipStep,
  onRestart,
  onClose,
}: TutorialBarProps): JSX.Element {
  return (
    <footer
      className="shrink-0 min-h-[46px] min-w-0 flex items-center gap-3 px-3 py-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)]"
      role="region"
      aria-label="Guided tutorial"
      data-testid="tutorial-bar"
      data-step={step}
      data-total-steps={total}
      data-done={done ? 'true' : 'false'}
      data-finished={finished ? 'true' : 'false'}
    >
      {/* step counter */}
      <span className="shrink-0 font-mono text-[10px] font-semibold tracking-[0.12em] text-[var(--fg-muted)] tabular-nums">
        {finished ? 'TOUR COMPLETE' : `STEP ${step}/${total}`}
      </span>

      {/* progress segments */}
      <div className="shrink-0 flex items-center gap-1" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => {
          const complete = finished || i + 1 < step || (i + 1 === step && done);
          const current = !finished && !done && i + 1 === step;
          return (
            <span
              key={i}
              className={[
                'h-1 w-3 rounded-full',
                complete ? 'bg-[var(--ok)]' : current ? 'bg-[var(--accent)]' : 'bg-[var(--surface2)]',
              ].join(' ')}
            />
          );
        })}
      </div>

      {/* target badge */}
      {!finished && target && (
        <span className="shrink-0 px-1.5 py-0.5 text-[9px] font-mono font-semibold uppercase tracking-wider text-[var(--fg-muted)] bg-[var(--bg2)] border border-[var(--border)] rounded-[3px]">
          {target.toUpperCase()}
        </span>
      )}

      {/* instruction + live status */}
      <div className="flex-1 min-w-0 flex flex-col gap-0.5" aria-live="polite">
        {finished ? (
          <>
            <p className="text-[11.5px] font-semibold text-[var(--fg-strong)] leading-snug">
              Tutorial complete — you are at the controls.
            </p>
            <p className="text-[10.5px] text-[var(--fg-muted)] leading-snug">
              You went from cold shutdown to generator load. Restart to practise again, or close this bar with Close or the HUD button.
            </p>
          </>
        ) : (
          <>
            <div className="flex items-baseline gap-2 min-w-0">
              <p className="min-w-0 text-[11.5px] text-[var(--fg)] leading-snug">{instruction}</p>
              <span
                data-testid="tutorial-status"
                className={`shrink-0 font-mono text-[9px] font-semibold uppercase tracking-wider ${
                  done ? 'text-[var(--ok-fg)]' : 'text-[var(--accent)]'
                }`}
              >
                {done ? '✓ Done' : 'Your turn'}
              </span>
            </div>
            {hint && <p className="text-[10px] text-[var(--fg-muted)] leading-snug">{hint}</p>}
          </>
        )}
      </div>

      {/* controls */}
      <div className="shrink-0 flex items-center gap-1.5">
        {finished ? (
          <>
            <button type="button" className="chip-btn" onClick={onRestart} disabled={!onRestart}>
              Restart
            </button>
            <button type="button" className="chip-btn chip-btn--accent" onClick={onClose} disabled={!onClose}>
              Close
            </button>
          </>
        ) : (
          <>
            {step > 1 && (
              <button type="button" className="chip-btn" onClick={onRestart} disabled={!onRestart}>
                Restart
              </button>
            )}
            {tabLabel && onGoToTab && (
              <button type="button" className="chip-btn" onClick={onGoToTab}>
                Go to {tabLabel}
              </button>
            )}
            <button type="button" className="chip-btn" onClick={onSkipStep} disabled={!onSkipStep}>
              Skip step
            </button>
            <button type="button" className="chip-btn chip-btn--accent" onClick={onNext} disabled={!onNext || !done}>
              Next
            </button>
          </>
        )}
      </div>
    </footer>
  );
}
