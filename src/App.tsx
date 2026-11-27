import { useCallback, useEffect, useRef, useState } from 'react';
import ErrorBoundary from './components/ErrorBoundary';
import { StateButton } from './components/StateButton';
import {
  AnalogGauge,
  AnnunciatorBank,
  AtmosphericOverlay,
  RBMKCore,
  Synchroscope,
  TutorialBar,
} from './components';
import { ALARM_TILES, type AnnunciatorAlarmName } from './components/AnnunciatorBank';
import { SimulationProvider, useSimulation, RodCommand } from './lib/SimulationContext';
import { soundEngine, SOUND_TYPES } from './audio/SoundEngine';
import type { SoundType } from './audio/SoundEngine';
import { SCENARIO_PRESETS } from './components/EscModal';
import { Reactor } from '@/sim/reactor';
import { Telemetry } from '@/sim/state';

// ---------------------------------------------------------------------------
// Constants & Types
// ---------------------------------------------------------------------------

type StationTab = 'SIUR' | 'COOLANT' | 'SIUT';

const STATION_TABS: readonly { id: StationTab; label: string }[] = [
  { id: 'SIUR', label: '[1] SIUR' },
  { id: 'COOLANT', label: '[2] COOLANT' },
  { id: 'SIUT', label: '[3] SIUT' },
];

const TUTORIAL_TOTAL = 10;

interface TutorialStep {
  step: number;
  instruction: string;
  target: string;
  tab: StationTab;
  check: (tele: Telemetry) => boolean;
}

const TUTORIAL_STEPS: TutorialStep[] = [
  { step: 1, instruction: 'Observe the telemetry header: MWth, MWe, Reactivity, Period, Drum Level, Pressure.', target: 'telemetry', tab: 'SIUR', check: () => true },
  { step: 2, instruction: 'Watch the 20-tile annunciator fascia. Note any active alarms (glowing red).', target: 'annunciator', tab: 'SIUR', check: () => true },
  { step: 3, instruction: 'Press the AZ-5 SCRAM mushroom button to trigger emergency protection.', target: 'az5', tab: 'SIUR', check: (t) => (t.alarms & (1 << 0)) !== 0 },
  { step: 4, instruction: 'Reset AZ-5 (ESC menu → NOMINAL 100%) then enable AR AUTO for automatic regulation.', target: 'ar-auto', tab: 'SIUR', check: (t) => t.ar_auto === 1 },
  { step: 5, instruction: 'Start MCP 1–4 on the COOLANT panel to establish core flow.', target: 'mcp-1', tab: 'COOLANT', check: (t) => (t.mcp_mask & 0b1111) !== 0 },
  { step: 6, instruction: 'Start FW 1–2 on the COOLANT panel to feed the steam drums.', target: 'fw-1', tab: 'COOLANT', check: (t) => (t.feed_pump_mask & 0b11) !== 0 },
  { step: 7, instruction: 'Enable BRU-K AUTO on the COOLANT panel for automatic drum pressure control.', target: 'bruk-auto', tab: 'COOLANT', check: (t) => (t as any).bru_auto === 1 },
  { step: 8, instruction: 'Open TSV 1&2 on the SIUT panel to admit steam to the turbines.', target: 'tsv-1', tab: 'SIUT', check: (t) => (t.tg_state & 0b11) !== 0 },
  { step: 9, instruction: 'Synchronize TG-1: watch Synchroscope, then close Grid Breaker 1.', target: 'breaker-1', tab: 'SIUT', check: (t) => (t.tg_state & (1 << 1)) !== 0 },
  { step: 10, instruction: 'Raise GVP 1&2 to load the generator. Tutorial complete — you are now at the controls.', target: 'gvp-1', tab: 'SIUT', check: (t) => ((t as any).gvp?.[0] ?? 0) > 0.1 || ((t as any).gvp?.[1] ?? 0) > 0.1 },
];

// Map simulation alarm bits (from alm namespace) to the 20 annunciator tile names
const ANNUNCIATOR_ALARM_MAP: Record<AnnunciatorAlarmName, number | null> = {
  'AZ-5 SCRAM': 1 << 0,              // alm.AZ_ACTIVE
  'PERIOD < 10S': 1 << 2,            // alm.PERIOD_SHORT
  'POWER HIGH': 1 << 3,              // alm.POWER_HIGH
  'VOID COEFF +': 1 << 18,           // alm.VOID_HI (proxy for positive void coefficient)
  'XENON PIT': 1 << 4,               // alm.ORM_LOW (proxy for xenon pit reactivity margin)
  'DRUM LVL LOW': 1 << 6,            // alm.DRUM_LVL_LO
  'DRUM LVL HIGH': 1 << 7,           // alm.DRUM_LVL_HI
  'DRUM PRESS HI': 1 << 9,           // alm.DRUM_P_HI
  'CORE FLOW LOW': 1 << 11,          // alm.CORE_FLOW_LO
  'MCP TRIP': 1 << 11,               // alm.CORE_FLOW_LOW (proxy)
  'FEEDWATER LOW': 1 << 12,          // alm.FW_MISMATCH
  'BRU-K OPEN': 1 << 21,             // alm.RELIEF_OPEN (proxy)
  'TSV CLOSED': 1 << 15,             // alm.TURB_TRIP (proxy)
  'TURBINE TRIP': 1 << 15,           // alm.TURB_TRIP
  'OVERSPEED': 1 << 16,              // alm.OVERSPEED
  'GRID SYNC OK': 1 << 17,           // alm.SYNC_FAIL (inverted — active when NOT synced)
  'AR IN AUTO': null,                // Not an alarm — status indicator (mirrored from telemetry.ar_auto)
  'INTERLOCKS BYP': null,            // Not an alarm — status (mirrored from controls.interlocks_bypass)
  'CONDENSATE OK': 1 << 13,          // alm.DEAERATOR_LO (inverted)
  'CIRC WATER OK': 1 << 14,          // alm.VACUUM_LO (inverted)
};

// Six analog gauges for Tier 2 center
const ANALOG_GAUGE_SPECS = [
  { label: 'Reactivity', min: -1000, max: 1000, unit: 'pcm', dangerZone: { min: 500, max: 1000 }, valueKey: 'reactivity_pcm' as const, decimals: 0 },
  { label: 'Period', min: 0, max: 120, unit: 's', dangerZone: { min: 0, max: 10 }, valueKey: 'period_s' as const, decimals: 1 },
  { label: 'Thermal Power', min: 0, max: 3500, unit: 'MWth', dangerZone: { min: 3200, max: 3500 }, valueKey: 'p_thermal_mw' as const, decimals: 1 },
  { label: 'Neutron Flux', min: 0, max: 120, unit: '%', dangerZone: { min: 105, max: 120 }, valueKey: 'n_rel' as const, multiplier: 100, decimals: 2 },
  { label: 'Drum Level', min: -0.5, max: 2.4, unit: 'm', dangerZone: { min: -0.5, max: 0.2 }, valueKey: 'drum_level_m' as const, decimals: 2 },
  { label: 'Drum Pressure', min: 0, max: 10, unit: 'MPa', dangerZone: { min: 7.5, max: 10 }, valueKey: 'drum_press_mpa' as const, decimals: 2 },
] as const;

// ---------------------------------------------------------------------------
// Helper: get live telemetry from reactor
// ---------------------------------------------------------------------------
function getTelemetry(reactor: Reactor) {
  return reactor.tele();
}

// ---------------------------------------------------------------------------
// LiveTelemetryBar — reads from SimulationContext
// ---------------------------------------------------------------------------
function LiveTelemetryBar() {
  const { reactor } = useSimulation();
  const t = getTelemetry(reactor);

  return (
    <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums min-w-0" data-light-source="true">
      <span className="inline-flex items-baseline gap-1">
        <span className="text-zinc-500">MWth</span>
        <span className="text-zinc-100">{t.p_thermal_mw.toFixed(1)}</span>
      </span>
      <span className="inline-flex items-baseline gap-1">
        <span className="text-zinc-500">MWe</span>
        <span className="text-zinc-100">{t.p_electric_mw.toFixed(1)}</span>
      </span>
      <span className="inline-flex items-baseline gap-1">
        <span className="text-zinc-500">Reactivity pcm</span>
        <span className="text-zinc-100">{t.reactivity_pcm.toFixed(0)}</span>
      </span>
      <span className="inline-flex items-baseline gap-1">
        <span className="text-zinc-500">Period s</span>
        <span className="text-zinc-100">{t.period_s.toFixed(1)}</span>
      </span>
      <span className="inline-flex items-baseline gap-1">
        <span className="text-zinc-500">Drum Level m</span>
        <span className="text-zinc-100">{t.drum_level_m.toFixed(2)}</span>
      </span>
      <span className="inline-flex items-baseline gap-1">
        <span className="text-zinc-500">Pressure MPa</span>
        <span className="text-zinc-100">{t.drum_press_mpa.toFixed(2)}</span>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// SpeedControls — 1x / 2x / 5x / 10x / PAUSE
// ---------------------------------------------------------------------------
function SpeedControls() {
  const { timeScale, setTimeScale } = useSimulation();
  const SPEED_OPTIONS: readonly { label: string; scale: number }[] = [
    { label: '1x', scale: 1 },
    { label: '2x', scale: 2 },
    { label: '5x', scale: 5 },
    { label: '10x', scale: 10 },
    { label: 'PAUSE', scale: 0 },
  ];

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      {SPEED_OPTIONS.map((opt) => (
        <StateButton
          key={opt.label}
          label={opt.label}
          state={timeScale === opt.scale ? 'on' : 'off'}
          onClick={() => setTimeScale(opt.scale)}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// HUDToggle — OFF button for HUD elements
// ---------------------------------------------------------------------------
function HUDToggle({ onToggle }: { onToggle: () => void }) {
  return (
    <StateButton
      label="HUD OFF"
      state="off"
      onClick={onToggle}
    />
  );
}

// ---------------------------------------------------------------------------
// ESCButton — opens ESC modal
// ---------------------------------------------------------------------------
function ESCButton({ onClick }: { onClick: () => void }) {
  return (
    <StateButton
      label="ESC"
      state="off"
      onClick={onClick}
    />
  );
}

// ---------------------------------------------------------------------------
// LiveAnnunciatorBank — derives alarms from reactor.tele().alarms bitmask
// ---------------------------------------------------------------------------
function LiveAnnunciatorBank() {
  const { reactor, controls } = useSimulation();
  const t = getTelemetry(reactor);
  const simAlarms = t.alarms;

  const alarms: Record<string, boolean> = {};

  ALARM_TILES.forEach((name: AnnunciatorAlarmName) => {
    const bit = ANNUNCIATOR_ALARM_MAP[name];
    if (bit !== null) {
      // Standard alarm tiles: active when alarm bit is set
      alarms[name] = (simAlarms & bit) !== 0;
    } else {
      // Status tiles: reflect actual control/telemetry state
      if (name === 'AR IN AUTO') {
        alarms[name] = t.ar_auto === 1;
      } else if (name === 'INTERLOCKS BYP') {
        alarms[name] = controls.interlocks_bypass;
      } else if (name === 'GRID SYNC OK') {
        // GRID SYNC OK: at least one TG breaker closed (tg_state bits 1 & 4 = BRK1/BRK2)
        alarms[name] = (t.tg_state & 0b10010) !== 0;
      } else if (name === 'CONDENSATE OK') {
        alarms[name] = controls.condensate_pumps;
      } else if (name === 'CIRC WATER OK') {
        alarms[name] = controls.circulating_water;
      } else {
        alarms[name] = false;
      }
    }
  });

  const acknowledgeAll = useCallback(() => {
    // In a real implementation, this would acknowledge latched alarms
    // For now, just play a click sound
    soundEngine.playClick();
  }, []);

  const silenceAll = useCallback(() => {
    soundEngine.playClick();
  }, []);

  return (
    <AnnunciatorBank alarms={alarms} onAck={acknowledgeAll} onSilence={silenceAll} />
  );
}

// ---------------------------------------------------------------------------
// LiveAnalogGauges — six gauges in 3×2 grid
// ---------------------------------------------------------------------------
function LiveAnalogGauges() {
  const { reactor } = useSimulation();
  const t = getTelemetry(reactor);

  return (
    <>
      {ANALOG_GAUGE_SPECS.map((spec) => {
        let value: number;
        if (spec.valueKey === 'n_rel') {
          value = t.n_rel * (spec.multiplier ?? 1);
        } else {
          value = t[spec.valueKey];
        }
        const readout = `${value.toFixed(spec.decimals)}${spec.unit ? ` ${spec.unit}` : ''}`;
        return (
          <div key={spec.label} className="min-h-0 min-w-0">
            <AnalogGauge
              label={spec.label}
              value={value}
              min={spec.min}
              max={spec.max}
              unit={spec.unit}
              dangerZone={spec.dangerZone}
              readout={readout}
            />
          </div>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------------------
// LiveRBMKCore — wires rodData and channelData from simulation
// ---------------------------------------------------------------------------
function LiveRBMKCore() {
  const { reactor } = useSimulation();
  const t = getTelemetry(reactor);

  // Build rodData from telemetry rod positions
  const rodData: Record<string, { insertion: number; type: string }> = {};
  // Default rod layout matches RBMKCore.buildDefaultRods()
  const ROD_TYPES = ['RR', 'AR', 'USP', 'AZ'] as const;
  let i = 0;
  for (let row = 1; row < 29; row += 3) {
    for (let col = 1; col < 29; col += 3) {
      const type = ROD_TYPES[i % ROD_TYPES.length];
      const key = `${row}-${col}`;
      // Map telemetry rod groups to positions
      let insertion = 0;
      if (type === 'RR') insertion = t.rod_rr * 100;
      else if (type === 'AR') insertion = t.rod_ar * 100;
      else if (type === 'AZ') insertion = t.rod_az * 100;
      else if (type === 'USP') insertion = t.rod_usp * 100;
      rodData[key] = { insertion, type };
      i++;
    }
  }

  // Build channelData from core thermal state (simplified — uniform for now)
  const channelData: Record<string, { void: number; power: number }> = {};
  const voidPct = t.void_frac * 100;
  const powerPerChannel = t.p_fission_mw / 841; // ~MW per channel
  for (let row = 0; row < 29; row++) {
    for (let col = 0; col < 29; col++) {
      const key = `${row}-${col}`;
      channelData[key] = { void: voidPct, power: powerPerChannel };
    }
  }

  return <RBMKCore rodData={rodData} channelData={channelData} />;
}

// ---------------------------------------------------------------------------
// LiveTurbineGridPanel — reads TG data from simulation
// ---------------------------------------------------------------------------
function LiveTurbineGridPanel() {
  const { reactor, controls, setControl } = useSimulation();
  const t = getTelemetry(reactor);

  return (
    <div
      className="w-full h-full min-h-0 min-w-0 overflow-hidden flex flex-col gap-2 p-3 bg-zinc-950 border border-zinc-800 rounded"
      aria-label="Turbine & Grid"
      data-panel="turbine-grid"
    >
      <div className="shrink-0 flex items-center justify-between">
        <span className="text-xs font-mono tracking-widest text-zinc-300">TURBINE & GRID</span>
        <span className="text-[10px] font-mono text-zinc-500">SIUT</span>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 gap-2 content-start">
        {/* TSV 1&2 */}
        <div className="flex flex-col gap-2 min-h-0">
          <span className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">TSV 1&2</span>
          <div className="grid grid-cols-2 gap-2">
            <StateButton
              label="TSV 1"
              state={controls.tsv_open[0] ? 'on' : 'off'}
              onClick={() => setControl({ tsv_open: [true, controls.tsv_open[1]] })}
            />
            <StateButton
              label="TSV 2"
              state={controls.tsv_open[1] ? 'on' : 'off'}
              onClick={() => setControl({ tsv_open: [controls.tsv_open[0], true] })}
            />
          </div>
        </div>

        {/* GVP 1&2 */}
        <div className="flex flex-col gap-2 min-h-0">
          <span className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">GVP 1&2</span>
          <div className="grid grid-cols-2 gap-2">
            <StateButton
              label="GVP 1"
              state={controls.gvp[0] > 0.5 ? 'on' : controls.gvp[0] > 0 ? 'transitioning' : 'off'}
              onClick={() => {
                const next = controls.gvp[0] > 0 ? 0 : 1;
                setControl({ gvp: [next, controls.gvp[1]] });
              }}
            />
            <StateButton
              label="GVP 2"
              state={controls.gvp[1] > 0.5 ? 'on' : controls.gvp[1] > 0 ? 'transitioning' : 'off'}
              onClick={() => {
                const next = controls.gvp[1] > 0 ? 0 : 1;
                setControl({ gvp: [controls.gvp[0], next] });
              }}
            />
          </div>
        </div>

        {/* Turbine Reset */}
        <StateButton
          label="Turbine Reset"
          state="off"
          onClick={() => {
            setControl({ turbine_reset: [true, true] });
            soundEngine.playClick();
            // Auto-clear after a tick
            setTimeout(() => setControl({ turbine_reset: [false, false] }), 50);
          }}
        />

        {/* Grid Breakers 1&2 */}
        <div className="flex flex-col gap-2 min-h-0">
          <span className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">Grid Breakers 1&2</span>
          <div className="grid grid-cols-2 gap-2">
            <StateButton
              label="Grid Breaker 1"
              state={(t.tg_state & 2) ? 'on' : 'off'}
              onClick={() => setControl({ breaker_close: [true, controls.breaker_close[1]] })}
            />
            <StateButton
              label="Grid Breaker 2"
              state={(t.tg_state & 16) ? 'on' : 'off'}
              onClick={() => setControl({ breaker_close: [controls.breaker_close[0], true] })}
            />
          </div>
        </div>

        {/* Synchroscope readouts */}
        <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono text-zinc-400">
          <div className="flex flex-col gap-0.5">
            <span className="tracking-widest">TG-1 RPM</span>
            <span className="tabular-nums text-zinc-200">{Math.round(t.rpm_tg1).toFixed(0)}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="tracking-widest">TG-2 RPM</span>
            <span className="tabular-nums text-zinc-200">{Math.round(t.rpm_tg2).toFixed(0)}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="tracking-widest">Grid MWe</span>
            <span className="tabular-nums text-zinc-200">{t.p_electric_mw.toFixed(1)}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="tracking-widest">Condenser Vacuum</span>
            <span className="tabular-nums text-zinc-200">{(t.vacuum_pct * 100).toFixed(1)}%</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// LiveSIURPanel — wires SIUR controls to simulation
// ---------------------------------------------------------------------------
function LiveSIURPanel() {
  const { reactor, controls, setControl } = useSimulation();
  const t = getTelemetry(reactor);

  const handleAz5 = useCallback(() => {
    setControl({ az5: true });
    soundEngine.playRelay();
    setTimeout(() => setControl({ az5: false }), 50);
  }, [setControl]);

  const handleRodGroup = useCallback((groupIndex: number, command: RodCommand) => {
    setControl({
      rods: controls.rods.map((c, i) => (i === groupIndex ? command : c)),
    });
    soundEngine.playClick();
  }, [controls.rods, setControl]);

  const handleArAuto = useCallback(() => {
    setControl({ ar_auto: !controls.ar_auto });
    soundEngine.playClick();
  }, [controls.ar_auto, setControl]);

  const handleArSetpoint = useCallback((value: number) => {
    setControl({ ar_setpoint_rel: value / 100 });
  }, [setControl]);

  const rodPositions = [t.rod_rr, t.rod_ar, t.rod_az, t.rod_usp];

  return (
    <section
      className="w-full h-full min-h-0 min-w-0 overflow-hidden flex flex-col gap-1.5 p-2 bg-zinc-950 border border-zinc-800 rounded"
      aria-label="SIUR — Reactor & Rods"
      data-panel="siur"
    >
      <header className="shrink-0 flex items-center justify-between">
        <h2 className="text-xs font-mono tracking-widest text-zinc-300">SIUR — REACTOR & RODS</h2>
        <span className="text-[10px] font-mono text-zinc-500">STATION 1</span>
      </header>

      <div className="flex-1 min-h-0 grid grid-cols-12 gap-1.5">
        {/* AZ-5 SCRAM mushroom */}
        <div className="col-span-3 flex flex-col items-center justify-center gap-1">
          <div
            className={[
              'w-24 h-24 rounded-full border-4 flex items-center justify-center p-1.5',
              'bg-red-700 border-red-900 shadow-[0_6px_0_#7f1d1d,0_0_18px_rgba(239,68,68,0.45)]',
              (t.alarms & 1) ? 'ring-2 ring-red-300' : '',
            ].join(' ')}
            data-testid="az5-mushroom"
            data-latched={(t.alarms & 1) ? 'true' : 'false'}
          >
            <StateButton
              label="AZ-5 SCRAM"
              state={(t.alarms & 1) ? 'transitioning' : 'off'}
              onClick={handleAz5}
            />
          </div>
          <span className="text-[10px] font-mono text-red-300 tracking-widest">EMERGENCY PROTECTION</span>
        </div>

        {/* Rod group switches + AR AUTO + setpoint */}
        <div className="col-span-4 flex flex-col gap-1.5 min-h-0">
          <div className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">ROD GROUP SWITCHES</div>
          <div className="flex flex-col gap-1.5">
            {/* RR */}
            <StateButton
              label="RR"
              state={controls.rods[0] === RodCommand.Insert ? 'transitioning' : controls.rods[0] === RodCommand.Withdraw ? 'on' : 'off'}
              onClick={() => handleRodGroup(0, controls.rods[0] === RodCommand.Insert ? RodCommand.Stop : RodCommand.Insert)}
            />
            {/* AR */}
            <StateButton
              label="AR"
              state={controls.rods[1] === RodCommand.Insert ? 'transitioning' : controls.rods[1] === RodCommand.Withdraw ? 'on' : 'off'}
              onClick={() => handleRodGroup(1, controls.rods[1] === RodCommand.Insert ? RodCommand.Stop : RodCommand.Insert)}
            />
            {/* USP */}
            <StateButton
              label="USP"
              state={controls.rods[3] === RodCommand.Insert ? 'transitioning' : controls.rods[3] === RodCommand.Withdraw ? 'on' : 'off'}
              onClick={() => handleRodGroup(3, controls.rods[3] === RodCommand.Insert ? RodCommand.Stop : RodCommand.Insert)}
            />
          </div>
          <StateButton label="AR AUTO" state={controls.ar_auto ? 'on' : 'off'} onClick={handleArAuto} />
          <label className="flex flex-col gap-1 text-[10px] font-mono text-zinc-400 shrink-0">
            <span className="flex items-center justify-between">
              <span>AR SETPOINT</span>
              <span className="tabular-nums text-zinc-200">{(controls.ar_setpoint_rel * 100).toFixed(0)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={controls.ar_setpoint_rel * 100}
              onChange={(e) => handleArSetpoint(Number(e.target.value))}
              aria-label="AR setpoint percent"
              className="w-full accent-emerald-500"
            />
          </label>
        </div>

        {/* Rod insertion progress bars */}
        <div className="col-span-5 flex flex-col gap-1.5 min-h-0 overflow-hidden">
          <div className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">ROD INSERTION</div>
          {['RR', 'AR', 'AZ', 'USP'].map((group, i) => {
            const pct = Math.round(rodPositions[i] * 100);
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

// ---------------------------------------------------------------------------
// LiveCoolantFeedwaterPanel — wires Coolant controls to simulation
// ---------------------------------------------------------------------------
function LiveCoolantFeedwaterPanel() {
  const { controls, setControl } = useSimulation();

  const toggleMCP = useCallback((index: number) => {
    setControl({
      mcp_run: controls.mcp_run.map((v, i) => (i === index ? !v : v)),
    });
    soundEngine.playClick();
  }, [controls.mcp_run, setControl]);

  const toggleFW = useCallback((index: number) => {
    setControl({
      feed_pump_run: controls.feed_pump_run.map((v, i) => (i === index ? !v : v)),
    });
    soundEngine.playClick();
  }, [controls.feed_pump_run, setControl]);

  const toggleCondensate = useCallback(() => {
    setControl({ condensate_pumps: !controls.condensate_pumps });
    soundEngine.playClick();
  }, [controls.condensate_pumps, setControl]);

  const toggleCirculating = useCallback(() => {
    setControl({ circulating_water: !controls.circulating_water });
    soundEngine.playClick();
  }, [controls.circulating_water, setControl]);

  const setBrukValve = useCallback((value: number) => {
    setControl({ bruk_valve: value / 100 });
  }, [setControl]);

  const toggleBrukAuto = useCallback(() => {
    setControl({ bruk_auto: !controls.bruk_auto });
    soundEngine.playClick();
  }, [controls.bruk_auto, setControl]);

  return (
    <section
      className="w-full h-full min-h-0 min-w-0 overflow-hidden flex flex-col gap-1.5 p-2 bg-zinc-950 border border-zinc-800 rounded"
      aria-label="Coolant & Feedwater"
      data-panel="coolant-feedwater"
    >
      <header className="shrink-0 flex items-center justify-between">
        <h2 className="text-xs font-mono tracking-widest text-zinc-300">COOLANT & FEEDWATER</h2>
        <span className="text-[10px] font-mono text-zinc-500">STATION 2</span>
      </header>

      <div className="flex-1 min-h-0 grid grid-cols-12 gap-1.5">
        {/* Auxiliary pumps + BRU-K */}
        <div className="col-span-3 flex flex-col gap-1.5 min-h-0">
          <div className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">AUXILIARY PUMPS</div>
          <StateButton
            label="CONDENSATE PUMPS"
            state={controls.condensate_pumps ? 'on' : 'off'}
            onClick={toggleCondensate}
          />
          <StateButton
            label="CIRCULATING WATER"
            state={controls.circulating_water ? 'on' : 'off'}
            onClick={toggleCirculating}
          />
          <div className="flex-1" />
          {/* BRU-K bypass valve */}
          <label className="flex flex-col gap-1 text-[10px] font-mono text-zinc-400 shrink-0">
            <span className="flex items-center justify-between">
              <span>BRU-K BYPASS VALVE</span>
              <span className="tabular-nums text-zinc-200">{Math.round(controls.bruk_valve * 100)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(controls.bruk_valve * 100)}
              onChange={(e) => setBrukValve(Number(e.target.value))}
              aria-label="BRU-K bypass valve opening percent"
              className="w-full accent-amber-500"
            />
          </label>
          <StateButton label="BRU-K AUTO" state={controls.bruk_auto ? 'on' : 'off'} onClick={toggleBrukAuto} />
        </div>

        {/* Main circulation pumps MCP 1–8 */}
        <div className="col-span-5 flex flex-col gap-1.5 min-h-0">
          <div className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">MAIN CIRCULATION PUMPS</div>
          <div className="grid grid-cols-4 gap-1.5 auto-rows-min">
            {Array.from({ length: 8 }, (_, i) => (
              <StateButton
                key={`mcp-${i + 1}`}
                label={`MCP ${i + 1}`}
                state={controls.mcp_run[i] ? 'on' : 'off'}
                onClick={() => toggleMCP(i)}
              />
            ))}
          </div>
        </div>

        {/* Feedwater pumps FW 1–4 */}
        <div className="col-span-4 flex flex-col gap-1.5 min-h-0">
          <div className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">FEEDWATER PUMPS</div>
          <div className="flex flex-col gap-1.5">
            {Array.from({ length: 4 }, (_, i) => (
              <StateButton
                key={`fw-${i + 1}`}
                label={`FW ${i + 1}`}
                state={controls.feed_pump_run[i] ? 'on' : 'off'}
                onClick={() => toggleFW(i)}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// LiveTutorialBar — guided tutorial with auto-advance
// ---------------------------------------------------------------------------
function LiveTutorialBar() {
  const { reactor } = useSimulation();
  const t = getTelemetry(reactor);
  const [step, setStep] = useState(1);
  const [activeTab, setActiveTab] = useState<StationTab>('SIUR');
  const autoAdvanceRef = useRef(false);

  const currentStep = TUTORIAL_STEPS[step - 1];

  // Auto-switch tab to match step target
  useEffect(() => {
    if (currentStep.tab !== activeTab) {
      setActiveTab(currentStep.tab);
    }
  }, [currentStep.tab, activeTab]);

  // Check if step condition is met for auto-advance
  useEffect(() => {
    if (autoAdvanceRef.current) return;
    if (step >= TUTORIAL_TOTAL) return;
    if (currentStep.check(t)) {
      autoAdvanceRef.current = true;
      soundEngine.playClick();
      setTimeout(() => {
        setStep((s) => Math.min(s + 1, TUTORIAL_TOTAL));
        autoAdvanceRef.current = false;
      }, 300);
    }
  }, [t, step, currentStep]);

  const handleNext = useCallback(() => {
    if (step < TUTORIAL_TOTAL) {
      setStep((s) => s + 1);
      soundEngine.playClick();
    }
  }, [step]);

  const handleSkip = useCallback(() => {
    setStep(TUTORIAL_TOTAL);
    soundEngine.playClick();
  }, []);

  // Render pulsing ring around target elements by injecting a data attribute
  // The actual target highlighting is done via the TutorialTargetRing wrapper
  // in the panel components. Here we just show the tutorial bar.

  return (
    <TutorialBar
      step={step}
      total={TUTORIAL_TOTAL}
      instruction={currentStep.instruction}
      target={currentStep.target}
      onNext={handleNext}
      onSkip={handleSkip}
    />
  );
}

// ---------------------------------------------------------------------------
// LiveEscModal — scenario presets, fullscreen, particles, audio mixer
// ---------------------------------------------------------------------------
function LiveEscModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { setScenario, setTimeScale } = useSimulation();
  const [activeScenario, setActiveScenario] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [particles, setParticles] = useState(true);
  const [volumes, setVolumes] = useState<Record<SoundType, number>>({
    hum: 0.12,
    turbine: 0.22,
    click: 0.5,
    relay: 0.55,
    servo: 0.35,
    geiger: 0.6,
    klaxon: 0.45,
  });
  const [masterVolume, setMasterVolume] = useState(0.85);
  const [reverbMix, setReverbMix] = useState(0.28);

  useEffect(() => {
    if (isOpen) {
      setTimeScale(0); // Pause simulation when ESC menu opens
    } else {
      setTimeScale(1); // Resume at 1x when closed
    }
  }, [isOpen, setTimeScale]);

  const handleScenario = useCallback((id: string) => {
    setScenario(id);
    setActiveScenario(id);
    soundEngine.playClick();
  }, [setScenario]);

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

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="ESC Pause / Scenarios / Settings"
      data-testid="esc-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] min-h-0 flex flex-col gap-3 p-4 rounded border border-zinc-700 bg-[#09090b] text-zinc-100 shadow-2xl overflow-hidden">
        {/* Header */}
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

        {/* Scenario presets */}
        <section aria-label="Scenario presets" className="flex-1 min-h-0 overflow-auto">
          <h3 className="font-mono text-[10px] tracking-widest text-zinc-400 mb-1.5">SCENARIOS</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5 mb-3">
            {SCENARIO_PRESETS.map((s) => (
              <StateButton
                key={s.id}
                label={s.label}
                state={activeScenario === s.id ? 'on' : 'off'}
                onClick={() => handleScenario(s.id)}
              />
            ))}
          </div>
          <p className="font-mono text-[10px] text-zinc-500 min-h-[1em]">
            {SCENARIO_PRESETS.find((s) => s.id === activeScenario)?.description ?? 'Choose a scenario preset.'}
          </p>
        </section>

        {/* Display & Audio settings */}
        <section aria-label="Display & Audio" className="flex-1 min-h-0 overflow-auto">
          <h3 className="font-mono text-[10px] tracking-widest text-zinc-400 mb-1.5">DISPLAY & AUDIO</h3>
          <div className="grid grid-cols-2 gap-3 mb-4">
            {/* Fullscreen toggle */}
            <div className="flex items-center justify-between p-2 rounded border border-zinc-800 bg-zinc-950">
              <span className="font-mono text-xs text-zinc-300">Fullscreen</span>
              <StateButton
                label={fullscreen ? 'ON' : 'OFF'}
                state={fullscreen ? 'on' : 'off'}
                onClick={() => {
                  setFullscreen((v) => !v);
                  soundEngine.playClick();
                  if (!fullscreen) {
                    document.documentElement.requestFullscreen?.().catch(() => {});
                  } else {
                    document.exitFullscreen?.();
                  }
                }}
              />
            </div>

            {/* Particles toggle */}
            <div className="flex items-center justify-between p-2 rounded border border-zinc-800 bg-zinc-950">
              <span className="font-mono text-xs text-zinc-300">Particles</span>
              <StateButton
                label={particles ? 'ON' : 'OFF'}
                state={particles ? 'on' : 'off'}
                onClick={() => {
                  setParticles((v) => !v);
                  soundEngine.playClick();
                }}
              />
            </div>
          </div>

          {/* Master volume */}
          <div className="mb-3">
            <label className="flex items-center justify-between text-[10px] font-mono text-zinc-400 mb-1">
              <span>MASTER VOLUME</span>
              <span className="tabular-nums text-zinc-200">{Math.round(masterVolume * 100)}%</span>
            </label>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(masterVolume * 100)}
              onChange={(e) => handleMasterVolumeChange(Number(e.target.value) / 100)}
              className="w-full accent-emerald-500"
            />
          </div>

          {/* Reverb mix */}
          <div className="mb-3">
            <label className="flex items-center justify-between text-[10px] font-mono text-zinc-400 mb-1">
              <span>REVERB MIX</span>
              <span className="tabular-nums text-zinc-200">{Math.round(reverbMix * 100)}%</span>
            </label>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(reverbMix * 100)}
              onChange={(e) => handleReverbMixChange(Number(e.target.value) / 100)}
              className="w-full accent-amber-500"
            />
          </div>

          {/* Individual sound volumes */}
          <h4 className="font-mono text-[10px] tracking-widest text-zinc-400 mb-1.5">SOUND CHANNELS</h4>
          <div className="grid grid-cols-2 gap-2">
            {(SOUND_TYPES as SoundType[]).map((sound) => (
              <div key={sound} className="flex flex-col gap-1">
                <label className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                  <span>{sound.toUpperCase()}</span>
                  <span className="tabular-nums text-zinc-200">{Math.round(volumes[sound] * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(volumes[sound] * 100)}
                  onChange={(e) => handleVolumeChange(sound, Number(e.target.value) / 100)}
                  className="w-full accent-emerald-500"
                />
              </div>
            ))}
          </div>
        </section>

        {/* Footer close */}
        <footer className="shrink-0 flex items-center justify-end gap-2">
          <StateButton label="Close" state="on" onClick={onClose} />
        </footer>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// App — Main component
// ---------------------------------------------------------------------------
export default function App() {
  const [escOpen, setEscOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<StationTab>('SIUR');
  const tutorialTabRef = useRef<StationTab>('SIUR');

  // ESC key toggles the pause modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setEscOpen((open) => !open);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Initialize procedural sound engine
  useEffect(() => {
    soundEngine.init().catch(() => {
      // Autoplay policy may reject until first user gesture; ignore.
    });
  }, []);

  // Sync tutorial tab with main tab (tutorial overrides during active tutorial)
  // This is handled in LiveTutorialBar

  return (
    <SimulationProvider>
      <ErrorBoundary>
        <div className="h-screen w-screen overflow-hidden flex flex-col gap-1.5 p-1.5 bg-[#09090b] text-zinc-100 select-none min-h-0 min-w-0">
          {/* ============================ TIER 1 ============================ */}
          <header className="shrink-0 flex flex-col gap-1.5 min-w-0">
            {/* Top telemetry header + speed controls + HUD/ESC */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-2 py-1.5 rounded border border-zinc-800 bg-zinc-950 min-w-0">
              <div className="text-xs font-mono tracking-widest text-zinc-300 shrink-0">
                NUCLEONWEB — RBMK-1000
              </div>
              <LiveTelemetryBar />
              <div className="flex items-center gap-2 shrink-0">
                <SpeedControls />
                <HUDToggle onToggle={() => {}} />
                <ESCButton onClick={() => setEscOpen(true)} />
              </div>
            </div>

            {/* 20-Tile Annunciator Fascia */}
            <div className="shrink-0 min-w-0">
              <LiveAnnunciatorBank />
            </div>
          </header>

          {/* ============================ TIER 2 ============================ */}
          <section className="h-[44%] min-h-0 grid grid-cols-12 gap-1.5 min-w-0">
            {/* Left: RBMK Core (col-span-4) */}
            <div className="col-span-4 min-h-0 min-w-0">
              <div className="w-full h-full min-h-0 min-w-0">
                <LiveRBMKCore />
              </div>
            </div>

            {/* Center: 6 Analog Gauges in 3×2 grid (col-span-5) */}
            <div className="col-span-5 min-h-0 min-w-0 grid grid-cols-3 grid-rows-2 gap-1.5">
              <LiveAnalogGauges />
            </div>

            {/* Right: TurbineGridPanel + Synchroscope (col-span-3) */}
            <div className="col-span-3 min-h-0 min-w-0 flex flex-col gap-1.5">
              <div className="flex-1 min-h-0 min-w-0">
                <LiveTurbineGridPanel />
              </div>
              <div className="flex-1 min-h-0 min-w-0">
                <Synchroscope phaseDegrees={8} generatorName="TG-1" />
              </div>
            </div>
          </section>

          {/* ============================ TIER 3 ============================ */}
          <section className="flex-1 min-h-0 flex flex-col gap-1.5 min-w-0">
            {/* Tab Bar */}
            <div className="h-9 shrink-0 flex items-stretch gap-1.5 min-w-0" role="tablist">
              {STATION_TABS.map((tab) => (
                <StateButton
                  key={tab.id}
                  label={tab.label}
                  state={activeTab === tab.id ? 'on' : 'off'}
                  onClick={() => {
                    setActiveTab(tab.id);
                    tutorialTabRef.current = tab.id;
                  }}
                />
              ))}
            </div>

            {/* Active Panel */}
            <div className="flex-1 min-h-0 min-w-0">
              {activeTab === 'SIUR' && <LiveSIURPanel />}
              {activeTab === 'COOLANT' && <LiveCoolantFeedwaterPanel />}
              {activeTab === 'SIUT' && <LiveTurbineGridPanel />}
            </div>

            {/* Docked Tutorial Footer */}
            <LiveTutorialBar />
          </section>

          {/* Atmospheric Overlay */}
          <AtmosphericOverlay />

          {/* ESC Modal */}
          <LiveEscModal isOpen={escOpen} onClose={() => setEscOpen(false)} />
        </div>
      </ErrorBoundary>
    </SimulationProvider>
  );
}