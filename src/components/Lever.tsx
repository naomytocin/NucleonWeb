import { useCallback, useState } from 'react';

/**
 * Lever — vertical control-lever with an adjacent progress bar.
 *
 * A physical-style control lever that slides up/down in a track. Next to it
 * runs a vertical progress bar showing the actual system state (0..1). Perfect
 * for rod groups, valves, setpoints — anything with a commanded position and a
 * measured response.
 *
 * States:
 *   • off            — lever down, no power
 *   • transitioning  — lever in motion, bar animating
 *   • on             — lever up, fully engaged
 */
export type LeverState = 'off' | 'transitioning' | 'on';

export interface LeverProps {
  /** Label shown above the lever. */
  label: string;
  /** Current lever command state. */
  state?: LeverState;
  /** Measured actual value 0..1 for the progress bar. */
  value?: number;
  /** Fired when the lever is toggled. */
  onToggle?: () => void;
  disabled?: boolean;
  /** Tutorial target identifier for highlighting. */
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
  const [pressed, setPressed] = useState(false);
  const s = state ?? 'off';
  const v = clamp(value ?? 0, 0, 1);
  const isTransitioning = s === 'transitioning';
  const isOn = s === 'on';

  const handleClasses = [
    'lever-handle',
    isTransitioning ? 'lever-handle-transitioning' : isOn ? 'lever-handle-on' : 'lever-handle-off',
    pressed ? 'scale-95' : '',
    disabled ? 'opacity-50 cursor-not-allowed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const barPct = Math.round(v * 100);
  const barFillClasses = [
    'lever-bar-fill',
    isTransitioning ? 'lever-bar-fill-transitioning' : isOn ? 'lever-bar-fill-on' : 'lever-bar-fill-off',
  ]
    .filter(Boolean)
    .join(' ');

  const handleMouseDown = useCallback(() => {
    if (!disabled) setPressed(true);
  }, [disabled]);
  const handleMouseUp = useCallback(() => setPressed(false), []);

  return (
    <div className="lever-control" data-tutorial-target={dataTutorialTarget}>
      <div className="lever-label">{label}</div>

      <div
        className="lever-track"
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
      >
        <div
          className={handleClasses}
          role="switch"
          aria-checked={isOn}
          onClick={onToggle}
        />
      </div>

      <div className="lever-bar-track">
        <div
          className={barFillClasses}
          style={{ height: `${barPct}%` }}
        />
      </div>
    </div>
  );
}

export default Lever;
