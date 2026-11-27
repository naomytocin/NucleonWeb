import { useState } from 'react';
import type { JSX } from 'react';
import StateButton from './StateButton';
import type { StateButtonState } from './StateButton';

/**
 * SIURPanel — Station SIUR: Reactor & Rods (control-room station 1).
 *
 * STUB panel. Contains:
 *  - AZ-5 SCRAM mushroom button (emergency protection latch)
 *  - Rod group switches RR / AR / USP (manual insert/withdraw selection)
 *  - AR AUTO toggle (automatic regulator engage)
 *  - AR Setpoint slider (fission-power setpoint, % of nominal)
 *  - Rod insertion progress bars (RR / AR / AZ / USP, 0..1 inserted)
 *
 * No simulation wiring yet; local component state only.
 */

/** Manual rod groups per RBMK-1000 SIUR (AZ group is scram-dedicated). */
export const ROD_GROUPS = ['RR', 'AR', 'USP'] as const;
export type RodGroup = (typeof ROD_GROUPS)[number];

/** All rod channels shown in progress bars, including dedicated AZ scram group. */
export const ROD_BAR_GROUPS = ['RR', 'AR', 'AZ', 'USP'] as const;

export type RodDirection = 'stop' | 'insert' | 'withdraw';

export interface SIURPanelProps {
  /** Initial rod insertion per bar group [0..1]; defaults to nominal. */
  rodPositions?: readonly number[];
  /** Initial AR setpoint, percent of nominal fission power. */
  arSetpointPct?: number;
}

function clampPct(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(100, Math.max(0, v));
}

function stateFor(dir: RodDirection): StateButtonState {
  if (dir === 'insert') return 'transitioning';
  if (dir === 'withdraw') return 'on';
  return 'off';
}

export default function SIURPanel({ rodPositions, arSetpointPct = 100 }: SIURPanelProps): JSX.Element {
  const [az5Latched, setAz5Latched] = useState(false);
  const [rodDir, setRodDir] = useState<Record<RodGroup, RodDirection>>({
    RR: 'stop',
    AR: 'stop',
    USP: 'stop',
  });
  const [arAuto, setArAuto] = useState(false);
  const [arSetpoint, setArSetpoint] = useState(clampPct(arSetpointPct));

  const positions = ROD_BAR_GROUPS.map((_, i) => {
    const v = rodPositions?.[i];
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : undefined;
  });
  // Nominal stub insertion: manual groups partly withdrawn; AZ scram group parked fully withdrawn.
  const stubPositions = [0.45, 0.35, 0.0, 0.4]; // RR, AR, AZ, USP (AZ parked withdrawn; driven only on AZ-5)

  const toggleRod = (group: RodGroup): void => {
    setRodDir((prev) => ({
      ...prev,
      [group]: prev[group] === 'stop' ? 'insert' : 'stop',
    }));
  };

  return (
    <section
      className="w-full h-full min-h-0 min-w-0 overflow-hidden flex flex-col gap-1.5 p-2 bg-zinc-950 border border-zinc-800 rounded"
      aria-label="SIUR — Reactor & Rods"
      data-panel="siur"
    >
      <header className="shrink-0 flex items-center justify-between">
        <h2 className="text-xs font-mono tracking-widest text-zinc-300">SIUR — REACTOR &amp; RODS</h2>
        <span className="text-[10px] font-mono text-zinc-500">STATION 1</span>
      </header>

      <div className="flex-1 min-h-0 grid grid-cols-12 gap-1.5">
        {/* AZ-5 SCRAM mushroom */}
        <div className="col-span-3 flex flex-col items-center justify-center gap-1">
          <div
            className={[
              'w-24 h-24 rounded-full border-4 flex items-center justify-center p-1.5',
              'bg-red-700 border-red-900 shadow-[0_6px_0_#7f1d1d,0_0_18px_rgba(239,68,68,0.45)]',
              az5Latched ? 'ring-2 ring-red-300' : '',
            ].join(' ')}
            data-testid="az5-mushroom"
            data-latched={az5Latched ? 'true' : 'false'}
          >
            <StateButton
              label="AZ-5 SCRAM"
              state={az5Latched ? 'transitioning' : 'off'}
              onClick={() => setAz5Latched((v) => !v)}
            />
          </div>
          <span className="text-[10px] font-mono text-red-300 tracking-widest">EMERGENCY PROTECTION</span>
        </div>

        {/* Rod group switches + AR AUTO + setpoint */}
        <div className="col-span-4 flex flex-col gap-1.5 min-h-0">
          <div className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">ROD GROUP SWITCHES</div>
          <div className="flex flex-col gap-1.5">
            {ROD_GROUPS.map((group) => (
              <StateButton
                key={group}
                label={group}
                state={stateFor(rodDir[group])}
                onClick={() => toggleRod(group)}
              />
            ))}
          </div>
          <StateButton label="AR AUTO" state={arAuto ? 'on' : 'off'} onClick={() => setArAuto((v) => !v)} />
          <label className="flex flex-col gap-1 text-[10px] font-mono text-zinc-400 shrink-0">
            <span className="flex items-center justify-between">
              <span>AR SETPOINT</span>
              <span className="tabular-nums text-zinc-200">{arSetpoint.toFixed(0)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={arSetpoint}
              onChange={(e) => setArSetpoint(clampPct(Number(e.target.value)))}
              aria-label="AR setpoint percent"
              className="w-full accent-emerald-500"
            />
          </label>
        </div>

        {/* Rod insertion progress bars */}
        <div className="col-span-5 flex flex-col gap-1.5 min-h-0 overflow-hidden">
          <div className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">ROD INSERTION</div>
          {ROD_BAR_GROUPS.map((group, i) => {
            const pct = Math.round(((positions[i] ?? stubPositions[i] ?? 0) as number) * 100);
            return (
              <div key={group} className="flex items-center gap-2 text-[10px] font-mono" data-rod-group={group}>
                <span className="w-8 shrink-0 text-zinc-300">{group}</span>
                <div
                  className="flex-1 h-3 min-w-0 rounded-sm border border-zinc-800 bg-zinc-900 overflow-hidden"
                  role="progressbar"
                  aria-label={`${group} rod insertion`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct}
                >
                  <div className="h-full bg-emerald-500/70" style={{ width: `${pct}%` }} />
                </div>
                <span className="w-10 shrink-0 text-right tabular-nums text-zinc-400">{pct}%</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
