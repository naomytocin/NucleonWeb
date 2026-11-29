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
import { soundEngine, SOUND_TYPES, type SoundType } from './audio/SoundEngine';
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
  'MCP TRIP': 1 << 11,               // alm.CORE_FLOW_LO (proxy)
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
// LiveTelemetryBar — reads from SimulationContext, formats with .toFixed()
// ---------------------------------------------------------------------------

function LiveTelemetryBar() {
  const { reactor } = useSimulation();
  const t = getTelemetry(reactor);

  return (
    <div className="flex-1 min-w-0 flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums" data-light-source="true">
      <span className="inline-flex items-baseline gap-1.5">
        <span className="text-[var(--color-text-muted)]">MWth</span>
        <span className="text-[var(--color-text)]">{t.p_thermal_mw.toFixed(1)}</span>
      </span>
      <span className="inline-flex items-baseline gap-1.5">
        <span className="text-[var(--color-text-muted)]">MWe</span>
        <span className="text-[var(--color-text)]">{t.p_electric_mw.toFixed(1)}</span>
      </span>
      <span className="inline-flex items-baseline gap-1.5">
        <span className="text-[var(--color-text-muted)]">Reactivity</span>
        <span className="text-[var(--color-text)]">{t.reactivity_pcm.toFixed(0)} pcm</span>
      </span>
      <span className="inline-flex items-baseline gap-1.5">
        <span className="text-[var(--color-text-muted)]">Period</span>
        <span className="text-[var(--color-text)]">
          {Number.isFinite(t.period_s) && Math.abs(t.period_s) > 9998 ? '∞' : t.period_s.toFixed(1)} s
        </span>
      </span>
      <span className="inline-flex items-baseline gap-1.5">
        <span className="text-[var(--color-text-muted)]">Drum Level</span>
        <span className="text-[var(--color-text)]">{t.drum_level_m.toFixed(2)} m</span>
      </span>
      <span className="inline-flex items-baseline gap-1.5">
        <span className="text-[var(--color-text-muted)]">Pressure</span>
        <span className="text-[var(--color-text)]">{t.drum_press_mpa.toFixed(2)} MPa</span>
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
    <div className="flex items-center gap-1.5 shrink-0" data-light-source="true">
      {SPEED_OPTIONS.map((opt) => (
        <button
          key={opt.label}
          type="button"
          className={[
            'speed-btn',
            timeScale === opt.scale
              ? opt.scale === 0
                ? 'speed-btn-pause'
                : 'speed-btn-on'
              : 'speed-btn-off',
          ].join(' ')}
          onClick={() => setTimeScale(opt.scale)}
          data-light-source={timeScale === opt.scale ? 'true' : undefined}
          data-light-intensity={timeScale === opt.scale && opt.scale > 0 ? 1 : 0}
        >
          {opt.label}
        </button>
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
      variant="compact"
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
      variant="compact"
    />
  );
}

// ---------------------------------------------------------------------------
// AckSilencePill — compact ACK/SILENCE pill button docked in top telemetry bar
// ---------------------------------------------------------------------------

function AckSilencePill({ onAck, onSilence }: { onAck: () => void; onSilence: () => void }) {
  return (
    <button
      type="button"
      className="btn-pill btn-pill-ack"
      onClick={() => { onAck(); onSilence(); }}
      data-action="ack-silence"
      data-light-source="true"
      data-light-intensity={0.5}
    >
      <span>ACK / SILENCE</span>
    </button>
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

  return <AnnunciatorBank alarms={alarms} />;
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
  const ROD_TYPES = ['RR', 'AR', 'USP', 'AZ'] as const;
  let i = 0;
  for (let row = 1; row < 29; row += 3) {
    for (let col = 1; col < 29; col += 3) {
      const type = ROD_TYPES[i % ROD_TYPES.length];
      const key = `${row}-${col}`;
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
  const { reactor } = useSimulation();
  const t = getTelemetry(reactor);

  return (
    <div
      className="w-full h-full min-h-0 min-w-0 overflow-hidden flex flex-col gap-2 p-3 panel"
      aria-label="Turbine & Grid Telemetry"
      data-panel="turbine-grid"
    >
      <div className="shrink-0 flex items-center justify-between">
        <span className="text-xs font-mono tracking-widest text-[var(--color-text-dim)]">TURBINE & GRID</span>
        <span className="text-[10px] font-mono text-[var(--color-text-muted)]">SIUT</span>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-2 gap-2 content-start">
        {/* Synchroscope readouts */}
        <div className="col-span-2 grid grid-cols-2 gap-2 text-[10px] font-mono text-[var(--color-text-muted)]">
          <div className="flex flex-col gap-0.5">
            <span className="tracking-widest">TG-1 RPM</span>
            <span className="tabular-nums text-[var(--color-text)]">{Math.round(t.rpm_tg1).toFixed(0)}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="tracking-widest">TG-2 RPM</span>
            <span className="tabular-nums text-[var(--color-text)]">{Math.round(t.rpm_tg2).toFixed(0)}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="tracking-widest">Grid MWe</span>
            <span className="tabular-nums text-[var(--color-text)]">{t.p_electric_mw.toFixed(1)}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="tracking-widest">Condenser Vacuum</span>
            <span className="tabular-nums text-[var(--color-text)]">{(t.vacuum_pct * 100).toFixed(1)}%</span>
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
    soundEngine.playScram();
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
    soundEngine.playSliderDetent();
  }, [setControl]);

  const rodPositions = [t.rod_rr, t.rod_ar, t.rod_az, t.rod_usp];

  return (
    <section
      className="w-full h-full min-h-0 min-w-0 overflow-hidden flex flex-col gap-2 p-3 panel"
      aria-label="SIUR — Reactor & Rods"
      data-panel="siur"
    >
      <header className="panel-header">
        <h2 className="panel-title">SIUR — REACTOR & RODS</h2>
        <span className="panel-badge">STATION 1</span>
      </header>

      <div className="flex-1 min-h-0 grid grid-cols-12 gap-2 p-2">
        {/* AZ-5 SCRAM mushroom */}
        <div className="col-span-3 flex flex-col items-center justify-center gap-2">
          <div
            className="relative"
            data-testid="az5-mushroom"
            data-latched={(t.alarms & 1) ? 'true' : 'false'}
          >
            <StateButton
              label="AZ-5 SCRAM"
              state={(t.alarms & 1) ? 'transitioning' : 'off'}
              onClick={handleAz5}
              variant="mushroom"
              data-light-source={(t.alarms & 1) ? 'true' : undefined}
              data-light-intensity={(t.alarms & 1) ? 1 : 0}
            />
          </div>
          <span className="text-[10px] font-mono text-[var(--color-critical)] tracking-widest">EMERGENCY PROTECTION</span>
        </div>

        {/* Rod group switches + AR AUTO + setpoint */}
        <div className="col-span-4 flex flex-col gap-2 min-h-0">
          <div className="label-section shrink-0">ROD GROUP SWITCHES</div>
          <div className="flex flex-col gap-1.5">
            {/* RR */}
            <StateButton
              label="RR"
              state={controls.rods[0] === RodCommand.Insert ? 'transitioning' : controls.rods[0] === RodCommand.Withdraw ? 'on' : 'off'}
              onClick={() => handleRodGroup(0, controls.rods[0] === RodCommand.Insert ? RodCommand.Stop : RodCommand.Insert)}
              data-light-source={controls.rods[0] !== RodCommand.Stop ? 'true' : undefined}
            />
            {/* AR */}
            <StateButton
              label="AR"
              state={controls.rods[1] === RodCommand.Insert ? 'transitioning' : controls.rods[1] === RodCommand.Withdraw ? 'on' : 'off'}
              onClick={() => handleRodGroup(1, controls.rods[1] === RodCommand.Insert ? RodCommand.Stop : RodCommand.Insert)}
              data-light-source={controls.rods[1] !== RodCommand.Stop ? 'true' : undefined}
            />
            {/* USP */}
            <StateButton
              label="USP"
              state={controls.rods[3] === RodCommand.Insert ? 'transitioning' : controls.rods[3] === RodCommand.Withdraw ? 'on' : 'off'}
              onClick={() => handleRodGroup(3, controls.rods[3] === RodCommand.Insert ? RodCommand.Stop : RodCommand.Insert)}
              data-light-source={controls.rods[3] !== RodCommand.Stop ? 'true' : undefined}
            />
          </div>
          <StateButton
            label="AR AUTO"
            state={controls.ar_auto ? 'on' : 'off'}
            onClick={handleArAuto}
            data-light-source={controls.ar_auto ? 'true' : undefined}
          />
          <label className="flex flex-col gap-1.5 font-mono text-[var(--color-text-muted)] shrink-0">
            <span className="flex items-center justify-between">
              <span className="text-[10px] tracking-widest">AR SETPOINT</span>
              <span className="tabular-nums text-[var(--color-text)]">{(controls.ar_setpoint_rel * 100).toFixed(0)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={controls.ar_setpoint_rel * 100}
              onChange={(e) => handleArSetpoint(Number(e.target.value))}
              aria-label="AR setpoint percent"
              className="input-range input-range-accent-emerald"
            />
          </label>
        </div>

        {/* Rod insertion progress bars */}
        <div className="col-span-5 flex flex-col gap-2 min-h-0 overflow-hidden">
          <div className="label-section shrink-0">ROD INSERTION</div>
          {['RR', 'AR', 'AZ', 'USP'].map((group, idx) => {
            const pct = Math.round(rodPositions[idx] * 100);
            return (
              <div key={group} className="flex items-center gap-2 text-[10px] font-mono" data-rod-group={group}>
                <span className="w-8 shrink-0 text-[var(--color-text-dim)]">{group}</span>
                <div
                  className="progress-track flex-1"
                  role="progressbar"
                  aria-label={`${group} rod insertion`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct}
                >
                  <div
                    className="progress-fill progress-fill-emerald"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-10 shrink-0 text-right tabular-nums text-[var(--color-text-muted)]">{pct}%</span>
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
    soundEngine.playBreakerSwitch(controls.mcp_run[index] === false);
  }, [controls.mcp_run, setControl]);

  const toggleFW = useCallback((index: number) => {
    setControl({
      feed_pump_run: controls.feed_pump_run.map((v, i) => (i === index ? !v : v)),
    });
    soundEngine.playBreakerSwitch(controls.feed_pump_run[index] === false);
  }, [controls.feed_pump_run, setControl]);

  const toggleCondensate = useCallback(() => {
    setControl({ condensate_pumps: !controls.condensate_pumps });
    soundEngine.playBreakerSwitch(!controls.condensate_pumps);
  }, [controls.condensate_pumps, setControl]);

  const toggleCirculating = useCallback(() => {
    setControl({ circulating_water: !controls.circulating_water });
    soundEngine.playBreakerSwitch(!controls.circulating_water);
  }, [controls.circulating_water, setControl]);

  const setBrukValve = useCallback((value: number) => {
    setControl({ bruk_valve: value / 100 });
    soundEngine.playSliderDetent();
  }, [setControl]);

  const toggleBrukAuto = useCallback(() => {
    setControl({ bruk_auto: !controls.bruk_auto });
    soundEngine.playClick();
  }, [controls.bruk_auto, setControl]);

  return (
    <section
      className="w-full h-full min-h-0 min-w-0 overflow-hidden flex flex-col gap-2 p-3 panel"
      aria-label="Coolant & Feedwater"
      data-panel="coolant-feedwater"
    >
      <header className="panel-header">
        <h2 className="panel-title">COOLANT & FEEDWATER</h2>
        <span className="panel-badge">STATION 2</span>
      </header>

      <div className="flex-1 min-h-0 grid grid-cols-12 gap-2 p-2">
        {/* Auxiliary pumps + BRU-K */}
        <div className="col-span-3 flex flex-col gap-2 min-h-0">
          <div className="label-section shrink-0">AUXILIARY PUMPS</div>
          <StateButton
            label="CONDENSATE PUMPS"
            state={controls.condensate_pumps ? 'on' : 'off'}
            onClick={toggleCondensate}
            data-light-source={controls.condensate_pumps ? 'true' : undefined}
          />
          <StateButton
            label="CIRCULATING WATER"
            state={controls.circulating_water ? 'on' : 'off'}
            onClick={toggleCirculating}
            data-light-source={controls.circulating_water ? 'true' : undefined}
          />
          <div className="flex-1" />
          {/* BRU-K bypass valve */}
          <label className="flex flex-col gap-1.5 font-mono text-[var(--color-text-muted)] shrink-0">
            <span className="flex items-center justify-between">
              <span className="text-[10px] tracking-widest">BRU-K BYPASS VALVE</span>
              <span className="tabular-nums text-[var(--color-text)]">{Math.round(controls.bruk_valve * 100)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(controls.bruk_valve * 100)}
              onChange={(e) => setBrukValve(Number(e.target.value))}
              aria-label="BRU-K bypass valve opening percent"
              className="input-range input-range-accent-amber"
            />
          </label>
          <StateButton
            label="BRU-K AUTO"
            state={controls.bruk_auto ? 'on' : 'off'}
            onClick={toggleBrukAuto}
            data-light-source={controls.bruk_auto ? 'true' : undefined}
          />
        </div>

        {/* Main circulation pumps MCP 1–8 */}
        <div className="col-span-5 flex flex-col gap-2 min-h-0">
          <div className="label-section shrink-0">MAIN CIRCULATION PUMPS</div>
          <div className="grid grid-cols-4 gap-1.5 auto-rows-min">
            {Array.from({ length: 8 }, (_, i) => (
              <StateButton
                key={`mcp-${i + 1}`}
                label={`MCP ${i + 1}`}
                state={controls.mcp_run[i] ? 'on' : 'off'}
                onClick={() => toggleMCP(i)}
                data-light-source={controls.mcp_run[i] ? 'true' : undefined}
              />
            ))}
          </div>
        </div>

        {/* Feedwater pumps FW 1–4 */}
        <div className="col-span-4 flex flex-col gap-2 min-h-0">
          <div className="label-section shrink-0">FEEDWATER PUMPS</div>
          <div className="flex flex-col gap-1.5">
            {Array.from({ length: 4 }, (_, i) => (
              <StateButton
                key={`fw-${i + 1}`}
                label={`FW ${i + 1}`}
                state={controls.feed_pump_run[i] ? 'on' : 'off'}
                onClick={() => toggleFW(i)}
                data-light-source={controls.feed_pump_run[i] ? 'true' : undefined}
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
// LiveEscModal — scenario presets, fullscreen, particles toggle, audio mixer
// ---------------------------------------------------------------------------

function LiveEscModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { setScenario, setTimeScale } = useSimulation();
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
            <p className="modal-subtitle">Scenarios · Settings · Resume</p>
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
          <div className="grid grid-cols-2 gap-3 mb-4">
            {/* Fullscreen toggle */}
            <div className="flex items-center justify-between p-3 rounded-lg border bg-[var(--color-void-elevated)]">
              <span className="font-mono text-xs text-[var(--color-text)]">Fullscreen</span>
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
                variant="compact"
              />
            </div>

            {/* Particles toggle */}
            <div className="flex items-center justify-between p-3 rounded-lg border bg-[var(--color-void-elevated)]">
              <span className="font-mono text-xs text-[var(--color-text)]">Particles</span>
              <StateButton
                label={particles ? 'ON' : 'OFF'}
                state={particles ? 'on' : 'off'}
                onClick={() => {
                  setParticles((v) => !v);
                  soundEngine.playClick();
                }}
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

// ---------------------------------------------------------------------------
// App — Main component
// ---------------------------------------------------------------------------

export default function App() {
  const [escOpen, setEscOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<StationTab>('SIUR');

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

  return (
    <SimulationProvider>
      <ErrorBoundary>
        <div className="h-screen w-screen overflow-hidden flex flex-col gap-2 p-2 bg-[var(--color-void)] text-[var(--color-text)] select-none min-h-0 min-w-0">
          {/* ============================ TIER 1 ============================ */}
          <header className="tier-1">
            {/* Top telemetry header + speed controls + HUD/ESC + ACK/SILENCE pill */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border panel min-w-0">
              <div className="text-xs font-mono tracking-widest text-[var(--color-text-dim)] shrink-0">
                NUCLEONWEB — RBMK-1000
              </div>
              <LiveTelemetryBar />
              <div className="flex items-center gap-2 shrink-0">
                <SpeedControls />
                <HUDToggle onToggle={() => {}} />
                <AckSilencePill
                  onAck={() => soundEngine.playClick()}
                  onSilence={() => soundEngine.playClick()}
                />
                <ESCButton onClick={() => setEscOpen(true)} />
              </div>
            </div>

            {/* 20-Tile Annunciator Fascia — full width, 4 banks × 5 tiles */}
            <div className="shrink-0 min-w-0" data-light-source="true">
              <LiveAnnunciatorBank />
            </div>
          </header>

          {/* ============================ TIER 2 ============================ */}
          <section className="tier-2 min-h-0">
            {/* Left: RBMK Core */}
            <div className="min-h-0 min-w-0 panel overflow-hidden">
              <div className="w-full h-full min-h-0 min-w-0 p-2">
                <LiveRBMKCore />
              </div>
            </div>

            {/* Center: 6 Analog Gauges in 3×2 grid */}
            <div className="min-h-0 min-w-0 grid grid-cols-3 grid-rows-2 gap-2 p-2">
              <LiveAnalogGauges />
            </div>

            {/* Right: TurbineGridPanel telemetry + Synchroscope */}
            <div className="min-h-0 min-w-0 flex flex-col gap-2">
              <div className="flex-1 min-h-0 min-w-0 panel overflow-hidden">
                <LiveTurbineGridPanel />
              </div>
              <div className="flex-1 min-h-0 min-w-0 panel overflow-hidden p-2">
                <Synchroscope phaseDegrees={8} generatorName="TG-1" />
              </div>
            </div>
          </section>

          {/* ============================ TIER 3 ============================ */}
          <section className="tier-3 min-h-0">
            {/* Tab Bar */}
            <div className="station-tabs" role="tablist">
              {STATION_TABS.map((tab) => (
                <StateButton
                  key={tab.id}
                  label={tab.label}
                  state={activeTab === tab.id ? 'on' : 'off'}
                  onClick={() => setActiveTab(tab.id)}
                  variant="compact"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                />
              ))}
            </div>

            {/* Active Panel */}
            <div className="flex-1 min-h-0 min-w-0 panel overflow-hidden">
              {activeTab === 'SIUR' && <LiveSIURPanel />}
              {activeTab === 'COOLANT' && <LiveCoolantFeedwaterPanel />}
              {activeTab === 'SIUT' && <LiveTurbineGridPanel />}
              {activeTab === 'SIUT' && <LiveTutorialBar />}
            </div>
          </section>

          {/* Atmospheric Overlay — non-interactive, pointer-events-none, bg-transparent */}
          <AtmosphericOverlay />

          {/* ESC Modal */}
          <LiveEscModal isOpen={escOpen} onClose={() => setEscOpen(false)} />
        </div>
      </ErrorBoundary>
    </SimulationProvider>
  );
}