import { useCallback } from 'react';

/**
 * Lever — vertical control lever with adjacent progress bar.
 *
 * Click the track to cycle: off → on → off. The handle slides up/down.
 * The bar next to it shows the measured actual value (0..1).
 */
export type LeverState = 'off' | 'transitioning' | 'on';

export interface LeverProps {
  label: string;
  state?: LeverState;
  value?: number;
  onToggle?: () => void;
  disabled?: boolean;
  'data-tutorial-target'?: string;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function Lever({
  label,
  state,
  value,
  onToggle,
  disabled = false,
  'data-tutorial-target': dataTutorialTarget,
}: LeverProps) {
  const s = state ?? 'off';
  const v = clamp(value ?? 0, 0, 1);
  const isOn = s === 'on';
  const isTransitioning = s === 'transitioning';

  const handleTop = isTransitioning ? '50%' : isOn ? '18%' : '82%';
  const handleBg = isOn ? 'var(--gruvbox-fg0)' : isTransitioning ? 'var(--gruvbox-fg1)' : 'var(--gruvbox-fg4)';
  const handleBorder = isOn ? 'var(--gruvbox-fg0)' : isTransitioning ? 'var(--gruvbox-fg1)' : 'var(--gruvbox-fg4)';
  const barPct = Math.round(v * 100);
  const barBg = isTransitioning ? 'var(--gruvbox-yellow)' : isOn ? 'var(--gruvbox-green)' : 'var(--gruvbox-bg3)';

  const handleClick = useCallback(() => {
    if (!disabled && onToggle) onToggle();
  }, [disabled, onToggle]);

  return (
    <div className="lever-control" data-tutorial-target={dataTutorialTarget}>
      <div className="lever-label">{label}</div>

      <div className="lever-body">
        <div
          className="lever-track"
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-label={`${label} lever`}
          aria-pressed={isOn}
          aria-disabled={disabled || undefined}
          onClick={handleClick}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleClick();
            }
          }}
        >
          <div
            className="lever-handle"
            style={{
              top: handleTop,
              background: handleBg,
              borderColor: handleBorder,
            }}
          />
        </div>

        <div className="lever-bar-track" aria-hidden="true">
          <div
            className="lever-bar-fill"
            style={{
              height: `${barPct}%`,
              background: barBg,
            }}
          />
        </div>
      </div>
    </div>
  );
}

export default Lever;
