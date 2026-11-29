import { useState, useCallback } from 'react';
import type { JSX } from 'react';
import StateButton from './StateButton';
import { soundEngine, SOUND_TYPES, type SoundType } from '../audio/SoundEngine';

/**
 * EscModal — ESC Pause / Scenarios / Settings modal (z-60).
 *
 * Controlled `isOpen` / `onClose`. When `isOpen` is true renders a
 * full-screen modal overlay with scenario preset buttons (StateButton) and a
 * close button; when `isOpen` is false renders nothing.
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
  const [fullscreen, setFullscreen] = useState(false);
  const [particles, setParticles] = useState(true);
  const [volumes, setVolumes] = useState<Record<SoundType, number>>({
    hum: 0.15,
    hvac: 0.08,
    turbine: 0.22,
    click: 0.5,
    relay: 0.55,
    servo: 0.35,
    geiger: 0.6,
    klaxon: 0.45,
    breakerSwitch: 0.7,
    motorizedValve: 0.5,
    rodDrive: 0.4,
    scram: 0.8,
    sliderDetent: 0.25,
    alarmChime: 0.6,
    ackSilence: 0.3,
  });
  const [masterVolume, setMasterVolume] = useState(0.85);
  const [reverbMix, setReverbMix] = useState(0.28);

  const handleScenario = useCallback((id: string) => {
    setActiveScenario(id);
    soundEngine.playClick();
  }, []);

  const handleVolumeChange = useCallback((sound: SoundType, value: number) => {
    const clamped = Math.max(0, Math.min(1, value));
    setVolumes((prev) => ({ ...prev, [sound]: clamped }));
    soundEngine.setSoundVolume(sound, clamped);
  }, []);

  const handleMasterVolumeChange = useCallback((value: number) => {
    const clamped = Math.max(0, Math.min(1, value));
    setMasterVolume(clamped);
    soundEngine.setVolume(clamped);
  }, []);

  const handleReverbMixChange = useCallback((value: number) => {
    const clamped = Math.max(0, Math.min(1, value));
    setReverbMix(clamped);
    soundEngine.setReverbMix(clamped);
  }, []);

  const handleFullscreenToggle = useCallback(() => {
    const next = !fullscreen;
    setFullscreen(next);
    soundEngine.playClick();
    if (next) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.();
    }
  }, [fullscreen]);

  const handleParticlesToggle = useCallback(() => {
    setParticles((v) => !v);
    soundEngine.playClick();
  }, []);

  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="ESC Pause / Scenarios / Settings"
      data-testid="esc-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-content animate-scale-in">
        {/* Header */}
        <header className="modal-header">
          <div>
            <h2 className="modal-title">PAUSED — ESC MENU</h2>
            <p className="modal-subtitle">Scenarios · Display & Audio · Resume</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] px-2 py-1 rounded border text-[var(--color-warning)] bg-[var(--color-warning-dim)] border-[var(--color-warning)]/30">
              PAUSE
            </span>
            <StateButton label="Close" state="off" onClick={onClose} variant="compact" />
          </div>
        </header>

        {/* Scenario presets */}
        <section aria-label="Scenario presets" className="modal-section">
          <h3 className="modal-section-title">SCENARIOS</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
            {SCENARIO_PRESETS.map((s) => (
              <StateButton
                key={s.id}
                label={s.label}
                state={activeScenario === s.id ? 'on' : 'off'}
                onClick={() => handleScenario(s.id)}
                variant="compact"
                title={s.description}
              />
            ))}
          </div>
          <p className="font-mono text-[10px] text-[var(--color-text-muted)] min-h-[1.5em]">
            {SCENARIO_PRESETS.find((s) => s.id === activeScenario)?.description ?? 'Choose a scenario preset.'}
          </p>
        </section>

        {/* Display & Audio settings */}
        <section aria-label="Display & Audio" className="modal-section">
          <h3 className="modal-section-title">DISPLAY & AUDIO</h3>

          {/* Toggles */}
          <div className="grid grid-cols-2 gap-3 mb-4">
            {/* Fullscreen toggle */}
            <div className="flex items-center justify-between p-3 rounded-lg border bg-[var(--color-void-elevated)]">
              <span className="font-mono text-xs text-[var(--color-text)]">Fullscreen</span>
              <StateButton
                label={fullscreen ? 'ON' : 'OFF'}
                state={fullscreen ? 'on' : 'off'}
                onClick={handleFullscreenToggle}
                variant="compact"
              />
            </div>

            {/* Particles toggle */}
            <div className="flex items-center justify-between p-3 rounded-lg border bg-[var(--color-void-elevated)]">
              <span className="font-mono text-xs text-[var(--color-text)]">Particles</span>
              <StateButton
                label={particles ? 'ON' : 'OFF'}
                state={particles ? 'on' : 'off'}
                onClick={handleParticlesToggle}
                variant="compact"
              />
            </div>
          </div>

          {/* Master volume */}
          <div className="mb-4">
            <label className="flex items-center justify-between font-mono text-[10px] text-[var(--color-text-muted)] mb-2">
              <span>MASTER VOLUME</span>
              <span className="tabular-nums text-[var(--color-text)]">{Math.round(masterVolume * 100)}%</span>
            </label>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(masterVolume * 100)}
              onChange={(e) => handleMasterVolumeChange(Number(e.target.value) / 100)}
              className="input-range input-range-accent-emerald w-full"
              aria-label="Master volume"
            />
          </div>

          {/* Reverb mix */}
          <div className="mb-4">
            <label className="flex items-center justify-between font-mono text-[10px] text-[var(--color-text-muted)] mb-2">
              <span>REVERB MIX</span>
              <span className="tabular-nums text-[var(--color-text)]">{Math.round(reverbMix * 100)}%</span>
            </label>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(reverbMix * 100)}
              onChange={(e) => handleReverbMixChange(Number(e.target.value) / 100)}
              className="input-range input-range-accent-amber w-full"
              aria-label="Reverb mix"
            />
          </div>

          {/* Individual sound volumes */}
          <h4 className="modal-section-title">SOUND CHANNELS</h4>
          <div className="grid grid-cols-2 gap-2">
            {(SOUND_TYPES as SoundType[]).map((sound) => (
              <div key={sound} className="flex flex-col gap-1.5">
                <label className="flex items-center justify-between font-mono text-[10px] text-[var(--color-text-muted)]">
                  <span>{sound.toUpperCase()}</span>
                  <span className="tabular-nums text-[var(--color-text)]">{Math.round(volumes[sound] * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(volumes[sound] * 100)}
                  onChange={(e) => handleVolumeChange(sound, Number(e.target.value) / 100)}
                  className="input-range input-range-accent-emerald w-full"
                  aria-label={`${sound} volume`}
                />
              </div>
            ))}
          </div>
        </section>

        {/* Footer close */}
        <footer className="shrink-0 flex items-center justify-end gap-2 border-t border-[var(--color-border)] pt-3">
          <StateButton label="Close" state="on" onClick={onClose} variant="compact" />
        </footer>
      </div>
    </div>
  );
}