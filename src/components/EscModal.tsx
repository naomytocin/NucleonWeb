import { useState } from 'react';
import type { JSX } from 'react';
import StateButton from './StateButton';

/**
 * EscModal — ESC Pause / Scenarios / Settings modal (z-50).
 *
 * STUB. Controlled `isOpen` / `onClose`. When `isOpen` is true renders a
 * full-screen modal overlay with scenario preset buttons (StateButton) and a
 * close button; when `isOpen` is false renders nothing.
 *
 * No simulation wiring yet; scenario selection is local stub state.
 */

export interface ScenarioPreset {
  id: string;
  label: string;
  description: string;
}

/** Scenario preset buttons shown in the ESC menu. */
export const SCENARIO_PRESETS: readonly ScenarioPreset[] = [
  { id: 'nominal-100', label: 'NOMINAL 100%', description: 'Steady full-power operation, all systems nominal.' },
  { id: 'hot-standby', label: 'HOT STANDBY', description: 'Hot shutdown, saturated coolant, MCPs running, rods in.' },
  { id: 'cold-shutdown', label: 'COLD SHUTDOWN', description: 'Refuelling-floor cold shutdown, atmospheric drums, 22 °C.' },
  { id: 'load-follow-50', label: 'LOAD FOLLOW 50%', description: '50 % electrical load with automatic regulator.' },
  { id: 'mcp-trip', label: 'MCP TRIP', description: 'One main circulation pump trips; manage flow and level.' },
  { id: 'turbine-trip', label: 'TURBINE TRIP', description: 'Turbine trip on both TGs; reactor to house load.' },
  { id: 'loss-of-feedwater', label: 'LOSS OF FEEDWATER', description: 'Feedwater pumps lost; protect drum level.' },
  { id: 'xenon-transient', label: 'XENON TRANSIENT', description: 'Post-shutdown xenon pit; manage reactivity margin.' },
];

export interface EscModalProps {
  /** Whether the modal is open. */
  isOpen: boolean;
  /** Close (resume). */
  onClose: () => void;
}

export default function EscModal({ isOpen, onClose }: EscModalProps): JSX.Element | null {
  const [activeScenario, setActiveScenario] = useState<string | null>(null);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="ESC Pause / Scenarios / Settings"
      data-testid="esc-modal"
      onClick={(e) => {
        // click on backdrop closes
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] min-h-0 flex flex-col gap-3 p-4 rounded border border-zinc-700 bg-[#09090b] text-zinc-100 shadow-2xl overflow-hidden">
        {/* header */}
        <header className="shrink-0 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-mono text-sm tracking-widest text-zinc-100">PAUSED — ESC MENU</h2>
            <p className="font-mono text-[10px] text-zinc-500">Scenarios · Settings · Resume</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] px-2 py-1 rounded border border-amber-500/50 bg-amber-950/60 text-amber-200">
              PAUSE
            </span>
            <StateButton label="Close" state="off" onClick={onClose} />
          </div>
        </header>

        {/* scenario presets */}
        <section aria-label="Scenario presets" className="flex-1 min-h-0 overflow-auto">
          <h3 className="font-mono text-[10px] tracking-widest text-zinc-400 mb-1.5">SCENARIOS</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5">
            {SCENARIO_PRESETS.map((s) => (
              <StateButton
                key={s.id}
                label={s.label}
                state={activeScenario === s.id ? 'on' : 'off'}
                onClick={() => setActiveScenario(s.id)}
              />
            ))}
          </div>
          <p className="font-mono text-[10px] text-zinc-500 mt-1.5 min-h-[1em]">
            {SCENARIO_PRESETS.find((s) => s.id === activeScenario)?.description ?? 'Choose a scenario preset.'}
          </p>
        </section>

        {/* footer close */}
        <footer className="shrink-0 flex items-center justify-end gap-2">
          <StateButton label="Close" state="on" onClick={onClose} />
        </footer>
      </div>
    </div>
  );
}
