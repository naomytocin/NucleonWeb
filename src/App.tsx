import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, Dispatch, ReactNode, SetStateAction } from 'react';
import ErrorBoundary from './components/ErrorBoundary';
import { StateButton } from './components/StateButton';
import {
  AnalogGauge,
  AnnunciatorBank,
  AtmosphericOverlay,
  CRTOverlay,
  RBMKCore,
  Synchroscope,
  TutorialBar,
} from './components';
import { ALARM_TILES, type AnnunciatorAlarmName, type AnnunciatorTone } from './components/AnnunciatorBank';
import { DEFAULT_ROD_POSITIONS, cellKey } from './components/RBMKCore';
import { SimulationProvider, useSimulation, RodCommand } from './lib/SimulationContext';
import { soundEngine, SOUND_TYPES, DEFAULT_SOUND_VOLUMES, type SoundType } from './audio/SoundEngine';
import { SCENARIO_PRESETS } from './components/EscModal';
import { alm, flags, tg, type ControlInputs, type Telemetry } from '@/sim/state';
import { THEMES, applyTheme, getSavedTheme, type ThemeId } from './lib/theme';
import { CRT_OPTIONS, applyCrt, getSavedCrt, type CrtLevel } from './lib/crt';

// ---------------------------------------------------------------------------
// Constants & Types
// ---------------------------------------------------------------------------

type StationTab = 'SIUR' | 'COOLANT' | 'SIUT';

const STATION_TABS: readonly { id: StationTab; label: string }[] = [
  { id: 'SIUR', label: 'SIUR' },
  { id: 'COOLANT', label: 'COOLANT' },
  { id: 'SIUT', label: 'SIUT' },
];

const TUTORIAL_TOTAL = 10;

interface TutorialStep {
  step: number;
  instruction: string;
  target: string;
  tab: StationTab;
  check: (t: Telemetry, c: ControlInputs, ackTick: number) => boolean;
}

const TUTORIAL_STEPS: TutorialStep[] = [
  {
    step: 1,
    instruction: 'Review the live telemetry: thermal power, electrical output, reactivity, period, drum level and pressure.',
    target: 'telemetry',
    tab: 'SIUR',
    check: () => false,
  },
  {
    step: 2,
    instruction: 'Scan the annunciator fascia. Unacknowledged alarms flash until you press ACK / SILENCE.',
    target: 'annunciators',
    tab: 'SIUR',
    check: () => false,
  },
  {
    step: 3,
    instruction: 'Press the AZ-5 SCRAM button in SIUR to trip the reactor.',
    target: 'az5',
    tab: 'SIUR',
    check: (t) => (t.flags & flags.AZ_ACTIVE) !== 0,
  },
  {
    step: 4,
    instruction: 'Press RESET AZ-5 in SIUR, then enable AR AUTO.',
    target: 'ar-auto',
    tab: 'SIUR',
    check: (t) => (t.flags & flags.AZ_ACTIVE) === 0 && t.ar_auto === 1,
  },
  {
    step: 5,
    instruction: 'On COOLANT, start MCP 1–4 to establish core flow.',
    target: 'mcp',
    tab: 'COOLANT',
    check: (_t, c) => c.mcp_run[0] && c.mcp_run[1] && c.mcp_run[2] && c.mcp_run[3],
  },
  {
    step: 6,
    instruction: 'On COOLANT, start FW 1 and FW 2 to feed the steam drums.',
    target: 'fw',
    tab: 'COOLANT',
    check: (_t, c) => c.feed_pump_run[0] && c.feed_pump_run[1],
  },
  {
    step: 7,
    instruction: 'Enable BRU-K AUTO on COOLANT for automatic drum pressure control.',
    target: 'bruk-auto',
    tab: 'COOLANT',
    check: (_t, c) => c.bruk_auto,
  },
  {
    step: 8,
    instruction: 'Open TSV 1 and TSV 2 on SIUT to admit steam to the turbines.',
    target: 'tsv',
    tab: 'SIUT',
    check: (_t, c) => c.tsv_open[0] && c.tsv_open[1],
  },
  {
    step: 9,
    instruction: 'Press ACK / SILENCE in the top bar to acknowledge annunciators and silence the klaxon.',
    target: 'ack-silence',
    tab: 'SIUT',
    check: (_t, _c, ackTick) => ackTick > 0,
  },
  {
    step: 10,
    instruction: 'Set GVP 1 or GVP 2 above 10% on SIUT to load the generator. You are at the controls.',
    target: 'gvp',
    tab: 'SIUT',
    check: (_t, c) => (c.gvp[0] ?? 0) > 0.1 || (c.gvp[1] ?? 0) > 0.1,
  },
];

// Six analog gauges for the instruments panel
const ANALOG_GAUGE_SPECS = [
  { label: 'Reactivity', min: -1000, max: 1000, unit: 'pcm', dangerZone: { min: 500, max: 1000 }, valueKey: 'reactivity_pcm' as const, decimals: 0 },
  { label: 'Period', min: 0, max: 120, unit: 's', dangerZone: { min: 0, max: 10 }, valueKey: 'period_s' as const, decimals: 1 },
  { label: 'Thermal Power', min: 0, max: 3500, unit: 'MWth', dangerZone: { min: 3200, max: 3500 }, valueKey: 'p_thermal_mw' as const, decimals: 1 },
  { label: 'Neutron Flux', min: 0, max: 120, unit: '%', dangerZone: { min: 105, max: 120 }, valueKey: 'n_rel' as const, multiplier: 100, decimals: 2 },
  { label: 'Drum Level', min: -0.5, max: 2.4, unit: 'm', dangerZone: { min: -0.5, max: 0.2 }, valueKey: 'drum_level_m' as const, decimals: 2 },
  { label: 'Drum Pressure', min: 0, max: 10, unit: 'MPa', dangerZone: { min: 7.5, max: 10 }, valueKey: 'drum_press_mpa' as const, decimals: 2 },
] as const;

const SPEED_OPTIONS: readonly { label: string; scale: number }[] = [
  { label: '1×', scale: 1 },
  { label: '2×', scale: 2 },
  { label: '5×', scale: 5 },
  { label: '10×', scale: 10 },
  { label: 'Pause', scale: 0 },
];

// Annunciator definition: tile name → semantic tone.
const ALARM_TONES: Record<AnnunciatorAlarmName, AnnunciatorTone> = {
  'AZ-5 SCRAM': 'alarm',
  'PERIOD < 10S': 'alarm',
  'POWER HIGH': 'alarm',
  'VOID COEFF +': 'alarm',
  'XENON PIT': 'alarm',
  'DRUM LVL LOW': 'alarm',
  'DRUM LVL HIGH': 'alarm',
  'DRUM PRESS HI': 'alarm',
  'CORE FLOW LOW': 'alarm',
  'MCP TRIP': 'alarm',
  'FEEDWATER LOW': 'alarm',
  'BRU-K OPEN': 'alarm',
  'TSV CLOSED': 'alarm',
  'TURBINE TRIP': 'alarm',
  'OVERSPEED': 'alarm',
  'GRID SYNC OK': 'ok',
  'AR IN AUTO': 'status',
  'INTERLOCKS BYP': 'warn',
  'CONDENSATE OK': 'ok',
  'CIRC WATER OK': 'ok',
};

const ROD_GROUPS: readonly { index: number; label: string; color: string }[] = [
  { index: 0, label: 'RR', color: 'var(--rod-rr)' },
  { index: 1, label: 'AR', color: 'var(--rod-ar)' },
  { index: 3, label: 'USP', color: 'var(--rod-usp)' },
];

const ROD_COMMANDS: readonly { label: string; cmd: RodCommand }[] = [
  { label: 'OUT', cmd: RodCommand.Withdraw },
  { label: 'HOLD', cmd: RodCommand.Stop },
  { label: 'IN', cmd: RodCommand.Insert },
];

const NODE_COUNT = 577;

// ---------------------------------------------------------------------------
// Small shared UI pieces
// ---------------------------------------------------------------------------

function Panel({
  title,
  meta,
  children,
  className = '',
  bodyClassName = '',
}: {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      <header className="panel-head">
        <h2 className="panel-title">{title}</h2>
        {meta != null && <span className="panel-meta">{meta}</span>}
      </header>
      <div className={`panel-body ${bodyClassName}`}>{children}</div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 min-w-0">
      <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-[var(--muted)] truncate">{label}</span>
      <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--fg)] whitespace-nowrap">{value}</span>
    </div>
  );
}

function RangeControl({
  label,
  value,
  onChange,
  accent,
  display,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  accent?: string;
  display?: string;
}) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--fg-muted)]">
        <span className="truncate">{label}</span>
        <span className="tabular-nums text-[var(--fg-strong)] shrink-0">{display ?? `${Math.round(value)}%`}</span>
      </span>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={Math.round(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="nw-range"
        style={{ '--range-accent': accent ?? 'var(--accent)' } as CSSProperties}
      />
    </label>
  );
}

function HeaderReadout({ label, value, tone }: { label: string; value: string; tone?: 'warn' | 'danger' }) {
  const color =
    tone === 'danger'
      ? 'text-[var(--danger-fg)]'
      : tone === 'warn'
        ? 'text-[var(--warn-fg)]'
        : 'text-[var(--fg-strong)]';
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-[var(--muted)] whitespace-nowrap">{label}</span>
      <span className={`font-mono text-[13px] font-semibold leading-none tabular-nums whitespace-nowrap ${color}`}>{value}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Telemetry + header controls
// ---------------------------------------------------------------------------

function LiveTelemetryBar() {
  const { reactor } = useSimulation();
  const t = reactor.tele();
  const periodInfinite = !Number.isFinite(t.period_s) || Math.abs(t.period_s) > 9998;
  const periodShort = !periodInfinite && t.period_s > 0 && t.period_s < 10;

  return (
    <div className="flex-1 min-w-0 flex items-center gap-4 overflow-hidden" data-light-source="true">
      <HeaderReadout label="MWth" value={t.p_thermal_mw.toFixed(1)} />
      <HeaderReadout label="MWe" value={t.p_electric_mw.toFixed(1)} />
      <HeaderReadout label="Reactivity · pcm" value={t.reactivity_pcm.toFixed(0)} tone={t.reactivity_pcm > 50 ? 'warn' : undefined} />
      <HeaderReadout label="Period · s" value={periodInfinite ? '∞' : t.period_s.toFixed(1)} tone={periodShort ? 'danger' : undefined} />
      <HeaderReadout label="Drum level · m" value={t.drum_level_m.toFixed(2)} />
      <HeaderReadout label="Pressure · MPa" value={t.drum_press_mpa.toFixed(2)} />
    </div>
  );
}

function SpeedControls() {
  const { timeScale, setTimeScale } = useSimulation();
  return (
    <div className="seg" role="group" aria-label="Simulation speed">
      {SPEED_OPTIONS.map((opt) => (
        <button
          key={opt.label}
          type="button"
          className={`seg-btn ${timeScale === opt.scale ? 'seg-btn--active' : ''}`}
          aria-pressed={timeScale === opt.scale}
          onClick={() => {
            setTimeScale(opt.scale);
            soundEngine.playClick();
          }}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function AckSilenceButton({ onAck }: { onAck: () => void }) {
  return (
    <button type="button" className="chip-btn" onClick={onAck} data-action="ack-silence" title="Acknowledge and silence alarms">
      ACK / SILENCE
    </button>
  );
}

function StationTabs({ activeTab, onChange }: { activeTab: StationTab; onChange: (tab: StationTab) => void }) {
  return (
    <div className="seg" role="tablist" aria-label="Station deck">
      {STATION_TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          className={`seg-btn ${activeTab === tab.id ? 'seg-btn--active' : ''}`}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Annunciators — derives tile states from telemetry + controls
// ---------------------------------------------------------------------------

function buildAlarms(t: Telemetry, c: ControlInputs): Record<AnnunciatorAlarmName, boolean> {
  const a = t.alarms;
  const breakerClosed = (t.tg_state & (tg.BRK1 | tg.BRK2)) !== 0;
  return {
    'AZ-5 SCRAM': (a & alm.AZ_ACTIVE) !== 0,
    'PERIOD < 10S': (a & alm.PERIOD_SHORT) !== 0,
    'POWER HIGH': (a & alm.POWER_HIGH) !== 0,
    'VOID COEFF +': (a & alm.VOID_HI) !== 0,
    'XENON PIT': (a & alm.ORM_LOW) !== 0,
    'DRUM LVL LOW': (a & alm.DRUM_LVL_LO) !== 0,
    'DRUM LVL HIGH': (a & alm.DRUM_LVL_HI) !== 0,
    'DRUM PRESS HI': (a & alm.DRUM_P_HI) !== 0,
    'CORE FLOW LOW': (a & alm.CORE_FLOW_LO) !== 0,
    'MCP TRIP': (a & alm.CORE_FLOW_LO) !== 0,
    'FEEDWATER LOW': (a & alm.FW_MISMATCH) !== 0,
    'BRU-K OPEN': (a & alm.RELIEF_OPEN) !== 0 || t.bypass_kgs > 0.5,
    'TSV CLOSED': (a & alm.TURB_TRIP) !== 0,
    'TURBINE TRIP': (a & alm.TURB_TRIP) !== 0,
    'OVERSPEED': (a & alm.OVERSPEED) !== 0,
    'GRID SYNC OK': breakerClosed,
    'AR IN AUTO': t.ar_auto === 1,
    'INTERLOCKS BYP': c.interlocks_bypass,
    'CONDENSATE OK': c.condensate_pumps,
    'CIRC WATER OK': c.circulating_water,
  };
}

function LiveAnnunciatorBank({ ackTick }: { ackTick: number }) {
  const { reactor, controls } = useSimulation();
  const t = reactor.tele();
  const alarms = buildAlarms(t, controls);

  const activeKey = ALARM_TILES.map((name) => (alarms[name] ? '1' : '0')).join('');
  const prevKeyRef = useRef('');
  const [flashing, setFlashing] = useState<Set<string>>(() => new Set());

  // Rising edges on alarm/warn tiles start flashing until acknowledged.
  useEffect(() => {
    const prev = prevKeyRef.current;
    const newly: string[] = [];
    ALARM_TILES.forEach((name, i) => {
      const now = activeKey[i] === '1';
      const was = prev[i] === '1';
      const tone = ALARM_TONES[name];
      if (now && !was && (tone === 'alarm' || tone === 'warn')) newly.push(name);
    });
    prevKeyRef.current = activeKey;
    if (newly.length > 0) {
      setFlashing((prevSet) => {
        const next = new Set(prevSet);
        for (const name of newly) next.add(name);
        return next;
      });
    }
  }, [activeKey]);

  // ACK / SILENCE clears every flashing tile.
  useEffect(() => {
    if (ackTick === 0) return;
    setFlashing(new Set());
  }, [ackTick]);

  const flashingActive = new Set<string>();
  for (const name of flashing) {
    if (alarms[name as AnnunciatorAlarmName]) flashingActive.add(name);
  }

  return <AnnunciatorBank alarms={alarms} tones={ALARM_TONES} flashing={flashingActive} />;
}

// ---------------------------------------------------------------------------
// Reactor core + rod banks
// ---------------------------------------------------------------------------

const RODBANK_GROUPS = [
  { label: 'RR', key: 'rod_rr', color: 'var(--rod-rr)' },
  { label: 'AR', key: 'rod_ar', color: 'var(--rod-ar)' },
  { label: 'USP', key: 'rod_usp', color: 'var(--rod-usp)' },
  { label: 'AZ', key: 'rod_az', color: 'var(--rod-az)' },
] as const;

function LiveRBMKCore() {
  const { reactor } = useSimulation();
  const t = reactor.tele();

  // Quantized dependencies so the 577-cell map only rebuilds when values move.
  const rodKey = `${t.rod_rr.toFixed(3)}|${t.rod_ar.toFixed(3)}|${t.rod_az.toFixed(3)}|${t.rod_usp.toFixed(3)}`;
  const powerMW = Math.round(t.p_fission_mw * 10) / 10;
  const voidPct = Math.round(t.void_frac * 1000) / 10;

  const { rodData, channelData } = useMemo(() => {
    const [rr, ar, az, usp] = rodKey.split('|').map(Number);
    const rods: Record<string, { insertion: number; type: string }> = {};
    for (const p of DEFAULT_ROD_POSITIONS) {
      let insert = 0;
      if (p.type === 'RR') insert = rr;
      else if (p.type === 'AR') insert = ar;
      else if (p.type === 'AZ') insert = az;
      else insert = usp;
      rods[cellKey(p.row, p.col)] = { insertion: Math.round(insert * 1000) / 10, type: p.type };
    }

    const channels: Record<string, { void: number; power: number }> = {};
    const meanMW = powerMW / NODE_COUNT;
    for (let row = 0; row < 29; row++) {
      for (let col = 0; col < 29; col++) {
        const dr = row - 14;
        const dc = col - 14;
        const rn = Math.sqrt(dr * dr + dc * dc) / 13.6;
        if (rn > 1) continue;
        // Radial peaking profile — symmetric in row/col about the centre.
        const shape = Math.max(0.35, 1.28 - 0.55 * rn * rn);
        channels[cellKey(row, col)] = {
          void: voidPct * (0.9 + 0.12 * (1 - rn)),
          power: meanMW * shape,
        };
      }
    }
    return { rodData: rods, channelData: channels };
  }, [rodKey, powerMW, voidPct]);

  return <RBMKCore rodData={rodData} channelData={channelData} />;
}

function CoreLegend() {
  const items = [
    { label: 'Fuel', color: 'var(--core-warm)' },
    { label: 'RR', color: 'var(--rod-rr)' },
    { label: 'AR', color: 'var(--rod-ar)' },
    { label: 'USP', color: 'var(--rod-usp)' },
    { label: 'AZ', color: 'var(--rod-az)' },
  ];
  return (
    <div className="shrink-0 flex items-center justify-center gap-3 pt-0.5">
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-[var(--muted)]">
          <span className="w-2 h-2 rounded-[2px] shrink-0" style={{ background: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

function LiveRodBanks() {
  const { reactor } = useSimulation();
  const t = reactor.tele();
  return (
    <div className="flex flex-col gap-1.5 px-2.5 py-2">
      {RODBANK_GROUPS.map((group) => {
        const pct = Math.round(t[group.key] * 100);
        return (
          <div key={group.label} className="flex items-center gap-2">
            <span className="w-7 shrink-0 font-mono text-[10px] font-semibold tracking-wider" style={{ color: group.color }}>
              {group.label}
            </span>
            <div
              className="flex-1 h-1.5 rounded-full bg-[var(--surface2)] overflow-hidden"
              role="progressbar"
              aria-label={`${group.label} rod insertion`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
            >
              <div className="h-full rounded-full transition-[width] duration-150" style={{ width: `${pct}%`, background: group.color }} />
            </div>
            <span className="w-8 shrink-0 text-right font-mono text-[10px] tabular-nums text-[var(--fg-muted)]">{pct}%</span>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Analog gauges
// ---------------------------------------------------------------------------

function LiveAnalogGauges() {
  const { reactor } = useSimulation();
  const t = reactor.tele();

  return (
    <>
      {ANALOG_GAUGE_SPECS.map((spec, index) => {
        let value: number;
        if (spec.valueKey === 'n_rel') {
          value = t.n_rel * (spec.multiplier ?? 1);
        } else {
          value = t[spec.valueKey];
        }
        const periodInfinite = spec.valueKey === 'period_s' && (!Number.isFinite(value) || Math.abs(value) > 9998);
        const readout = periodInfinite
          ? `∞ ${spec.unit}`
          : `${value.toFixed(spec.decimals)}${spec.unit ? ` ${spec.unit}` : ''}`;
        return (
          <div
            key={spec.label}
            className={[
              'min-h-0 min-w-0',
              index % 3 !== 2 ? 'border-r border-[var(--border)]' : '',
              index < 3 ? 'border-b border-[var(--border)]' : '',
            ].join(' ')}
          >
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
// SIUR — Reactor & rods
// ---------------------------------------------------------------------------

function LiveSIURPanel() {
  const { reactor, controls, setControl } = useSimulation();
  const t = reactor.tele();
  const latched = (t.flags & flags.AZ_ACTIVE) !== 0;

  const handleAz5 = useCallback(() => {
    setControl({ az5: true });
    soundEngine.playScram();
    window.setTimeout(() => setControl({ az5: false }), 80);
  }, [setControl]);

  const handleResetAz = useCallback(() => {
    setControl({ az_reset: true });
    soundEngine.playRelay();
    window.setTimeout(() => setControl({ az_reset: false }), 120);
  }, [setControl]);

  const setRodGroup = useCallback(
    (groupIndex: number, command: RodCommand) => {
      setControl({ rods: controls.rods.map((c, i) => (i === groupIndex ? command : c)) });
      soundEngine.playRelay();
    },
    [controls.rods, setControl],
  );

  const toggleArAuto = useCallback(() => {
    setControl({ ar_auto: !controls.ar_auto });
    soundEngine.playClick();
  }, [controls.ar_auto, setControl]);

  const setArSetpoint = useCallback(
    (value: number) => {
      setControl({ ar_setpoint_rel: value / 100 });
      soundEngine.playSliderDetent();
    },
    [setControl],
  );

  return (
    <div className="flex-1 min-h-0 grid grid-cols-12 gap-2 p-2 overflow-auto">
      {/* AZ-5 SCRAM */}
      <div className="col-span-4 min-w-0 flex flex-col items-center justify-center gap-2 rounded-[4px] border border-[var(--border)] bg-[var(--bg2)] p-2">
        <span className="section-label">Emergency protection</span>
        <button
          type="button"
          className={`az5-btn ${latched ? 'az5-btn--latched' : ''}`}
          data-testid="az5-mushroom"
          data-latched={latched ? 'true' : 'false'}
          aria-label="AZ-5 SCRAM"
          onClick={handleAz5}
        >
          AZ-5
        </button>
        <span
          className={`font-mono text-[9px] font-semibold uppercase tracking-[0.12em] ${
            latched ? 'text-[var(--danger-fg)]' : 'text-[var(--muted)]'
          }`}
        >
          {latched ? 'SCRAM LATCHED' : 'ARMED'}
        </span>
        {latched ? (
          <button type="button" className="chip-btn chip-btn--danger" onClick={handleResetAz}>
            Reset AZ-5
          </button>
        ) : (
          <span className="font-mono text-[9px] text-[var(--muted)]">Press to insert all rods</span>
        )}
      </div>

      {/* Rod group commands */}
      <div className="col-span-4 min-w-0 flex flex-col gap-1.5">
        <div className="section-label">Rod groups</div>
        {ROD_GROUPS.map((group) => {
          const cmd = controls.rods[group.index];
          return (
            <div key={group.label} className="flex items-center gap-2">
              <span className="w-9 shrink-0 font-mono text-[10px] font-semibold tracking-wider" style={{ color: group.color }}>
                {group.label}
              </span>
              <div className="seg flex-1">
                {ROD_COMMANDS.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    className={`seg-btn flex-1 px-1 ${cmd === opt.cmd ? 'seg-btn--active' : ''}`}
                    aria-pressed={cmd === opt.cmd}
                    onClick={() => setRodGroup(group.index, opt.cmd)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
        <p className="mt-auto font-mono text-[9px] leading-relaxed text-[var(--muted)]">
          OUT withdraws · IN inserts. The AZ bank moves only on AZ-5.
        </p>
      </div>

      {/* Automatic regulator */}
      <div className="col-span-4 min-w-0 flex flex-col gap-2">
        <div className="section-label">Automatic regulator</div>
        <StateButton label="AR AUTO" state={controls.ar_auto ? 'on' : 'off'} onClick={toggleArAuto} />
        <RangeControl label="AR setpoint" value={controls.ar_setpoint_rel * 100} onChange={setArSetpoint} accent="var(--info)" />
        <div className="mt-auto rounded-[4px] border border-[var(--border)] bg-[var(--bg2)] px-2.5 py-2 flex flex-col gap-1.5">
          <Stat label="ORM" value={`${t.orm_rods.toFixed(0)} rods`} />
          <Stat label="Reactivity" value={`${t.reactivity_pcm.toFixed(0)} pcm`} />
          <Stat label="AR setpoint" value={`${(t.ar_setpoint_rel * 100).toFixed(0)}%`} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// COOLANT — Pumps, feedwater, BRU-K
// ---------------------------------------------------------------------------

function LiveCoolantPanel() {
  const { reactor, controls, setControl } = useSimulation();
  const t = reactor.tele();

  const toggleMCP = useCallback(
    (index: number) => {
      setControl({ mcp_run: controls.mcp_run.map((v, i) => (i === index ? !v : v)) });
      soundEngine.playBreakerSwitch(!controls.mcp_run[index]);
    },
    [controls.mcp_run, setControl],
  );

  const toggleFW = useCallback(
    (index: number) => {
      setControl({ feed_pump_run: controls.feed_pump_run.map((v, i) => (i === index ? !v : v)) });
      soundEngine.playBreakerSwitch(!controls.feed_pump_run[index]);
    },
    [controls.feed_pump_run, setControl],
  );

  const toggleCondensate = useCallback(() => {
    setControl({ condensate_pumps: !controls.condensate_pumps });
    soundEngine.playBreakerSwitch(!controls.condensate_pumps);
  }, [controls.condensate_pumps, setControl]);

  const toggleCirculating = useCallback(() => {
    setControl({ circulating_water: !controls.circulating_water });
    soundEngine.playBreakerSwitch(!controls.circulating_water);
  }, [controls.circulating_water, setControl]);

  const toggleFeedAuto = useCallback(() => {
    setControl({ feed_valve_auto: !controls.feed_valve_auto });
    soundEngine.playClick();
  }, [controls.feed_valve_auto, setControl]);

  const setBrukValve = useCallback(
    (value: number) => {
      setControl({ bruk_valve: value / 100 });
      soundEngine.playSliderDetent();
    },
    [setControl],
  );

  const toggleBrukAuto = useCallback(() => {
    setControl({ bruk_auto: !controls.bruk_auto });
    soundEngine.playClick();
  }, [controls.bruk_auto, setControl]);

  return (
    <div className="flex-1 min-h-0 grid grid-cols-12 gap-2 p-2 overflow-auto">
      {/* Auxiliary + BRU-K */}
      <div className="col-span-3 min-w-0 flex flex-col gap-1.5">
        <div className="section-label">Auxiliary</div>
        <StateButton label="Condensate" state={controls.condensate_pumps ? 'on' : 'off'} onClick={toggleCondensate} />
        <StateButton label="Circ water" state={controls.circulating_water ? 'on' : 'off'} onClick={toggleCirculating} />
        <StateButton label="Feed auto" state={controls.feed_valve_auto ? 'on' : 'off'} onClick={toggleFeedAuto} />
        <div className="mt-auto flex flex-col gap-1.5">
          <RangeControl label="BRU-K valve" value={controls.bruk_valve * 100} onChange={setBrukValve} accent="var(--warn)" />
          <StateButton label="BRU-K auto" state={controls.bruk_auto ? 'on' : 'off'} onClick={toggleBrukAuto} />
        </div>
      </div>

      {/* Main circulation pumps MCP 1–8 */}
      <div className="col-span-5 min-w-0 flex flex-col gap-1.5">
        <div className="section-label">Main circulation pumps</div>
        <div className="grid grid-cols-4 gap-1.5">
          {Array.from({ length: 8 }, (_, i) => (
            <StateButton
              key={`mcp-${i + 1}`}
              label={`MCP ${i + 1}`}
              state={controls.mcp_run[i] ? 'on' : 'off'}
              onClick={() => toggleMCP(i)}
            />
          ))}
        </div>
        <div className="mt-auto grid grid-cols-2 gap-x-3 gap-y-1 pt-1 border-t border-[var(--border)]">
          <Stat label="Core flow" value={`${Math.round(t.core_flow_kgs)} kg/s`} />
          <Stat label="Pump speed" value={`${Math.round(t.mcp_speed_avg * 100)}%`} />
        </div>
      </div>

      {/* Feedwater pumps FW 1–4 */}
      <div className="col-span-4 min-w-0 flex flex-col gap-1.5">
        <div className="section-label">Feedwater pumps</div>
        <div className="grid grid-cols-2 gap-1.5">
          {Array.from({ length: 4 }, (_, i) => (
            <StateButton
              key={`fw-${i + 1}`}
              label={`FW ${i + 1}`}
              state={controls.feed_pump_run[i] ? 'on' : 'off'}
              onClick={() => toggleFW(i)}
            />
          ))}
        </div>
        <div className="mt-auto grid grid-cols-2 gap-x-3 gap-y-1 pt-1 border-t border-[var(--border)]">
          <Stat label="Feed flow" value={`${t.feedwater_kgs.toFixed(0)} kg/s`} />
          <Stat label="Drum level" value={`${t.drum_level_m.toFixed(2)} m`} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// SIUT — Turbine & grid controls
// ---------------------------------------------------------------------------

function LiveTurbinePanel() {
  const { reactor, controls, setControl } = useSimulation();
  const t = reactor.tele();

  const brk1 = (t.tg_state & tg.BRK1) !== 0;
  const brk2 = (t.tg_state & tg.BRK2) !== 0;
  const tripped = (t.tg_state & (tg.TRIP1 | tg.TRIP2)) !== 0;

  const toggleTsv = useCallback(
    (index: number) => {
      setControl({ tsv_open: controls.tsv_open.map((v, i) => (i === index ? !v : v)) });
      soundEngine.playMotorizedValve(!controls.tsv_open[index]);
    },
    [controls.tsv_open, setControl],
  );

  const pulseBreaker = useCallback(
    (index: number) => {
      const bit = index === 0 ? tg.BRK1 : tg.BRK2;
      const closed = (reactor.tele().tg_state & bit) !== 0;
      if (closed) {
        const next = controls.breaker_open.map((v, i) => (i === index ? true : v));
        setControl({ breaker_open: next });
        window.setTimeout(() => setControl({ breaker_open: next.map((v, i) => (i === index ? false : v)) }), 140);
      } else {
        const next = controls.breaker_close.map((v, i) => (i === index ? true : v));
        setControl({ breaker_close: next });
        window.setTimeout(() => setControl({ breaker_close: next.map((v, i) => (i === index ? false : v)) }), 140);
      }
      soundEngine.playBreakerSwitch(!closed);
    },
    [controls.breaker_close, controls.breaker_open, reactor, setControl],
  );

  const handleTurbineReset = useCallback(() => {
    setControl({ turbine_reset: [true, true] });
    soundEngine.playRelay();
    window.setTimeout(() => setControl({ turbine_reset: [false, false] }), 140);
  }, [setControl]);

  const setGvp = useCallback(
    (index: number, value: number) => {
      setControl({ gvp: controls.gvp.map((v, i) => (i === index ? value / 100 : v)) });
      soundEngine.playSliderDetent();
    },
    [controls.gvp, setControl],
  );

  return (
    <div className="flex-1 min-h-0 grid grid-cols-12 gap-2 p-2 overflow-auto">
      {/* Stop valves + trip reset */}
      <div className="col-span-4 min-w-0 flex flex-col gap-1.5">
        <div className="section-label">Turbine stop valves</div>
        <div className="grid grid-cols-2 gap-1.5">
          <StateButton label="TSV 1" state={controls.tsv_open[0] ? 'on' : 'off'} onClick={() => toggleTsv(0)} />
          <StateButton label="TSV 2" state={controls.tsv_open[1] ? 'on' : 'off'} onClick={() => toggleTsv(1)} />
        </div>
        <div className="section-label mt-1.5">Trip latch</div>
        <StateButton label="Turbine reset" state={tripped ? 'transitioning' : 'off'} onClick={handleTurbineReset} />
        <p className="font-mono text-[9px] leading-relaxed text-[var(--muted)]">
          Resets TG-1 and TG-2 trips when speed is below overspeed.
        </p>
      </div>

      {/* Grid breakers + speeds */}
      <div className="col-span-4 min-w-0 flex flex-col gap-1.5">
        <div className="section-label">Grid breakers</div>
        <div className="grid grid-cols-2 gap-1.5">
          <StateButton label="BRK 1" state={brk1 ? 'on' : 'off'} onClick={() => pulseBreaker(0)} />
          <StateButton label="BRK 2" state={brk2 ? 'on' : 'off'} onClick={() => pulseBreaker(1)} />
        </div>
        <p className="font-mono text-[9px] leading-relaxed text-[var(--muted)]">
          Close a breaker when the synchroscope needle is inside the green window.
        </p>
        <div className="mt-auto flex flex-col gap-1 pt-1 border-t border-[var(--border)]">
          <Stat label="TG-1 / TG-2" value={`${Math.round(t.rpm_tg1)} / ${Math.round(t.rpm_tg2)} rpm`} />
          <Stat label="Output" value={`${t.p_electric_mw.toFixed(1)} MWe`} />
        </div>
      </div>

      {/* Governor valves */}
      <div className="col-span-4 min-w-0 flex flex-col gap-2">
        <div className="section-label">Governor valves</div>
        <RangeControl label="GVP 1" value={controls.gvp[0] * 100} onChange={(v) => setGvp(0, v)} accent="var(--ok)" />
        <RangeControl label="GVP 2" value={controls.gvp[1] * 100} onChange={(v) => setGvp(1, v)} accent="var(--ok)" />
        <div className="mt-auto flex flex-col gap-1 pt-1 border-t border-[var(--border)]">
          <Stat label="Steam flow" value={`${t.steam_out_kgs.toFixed(0)} kg/s`} />
          <Stat label="Vacuum" value={`${t.vacuum_pct.toFixed(0)}%`} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Synchroscope + turbine/grid telemetry
// ---------------------------------------------------------------------------

function LiveSynchroPanel() {
  const { reactor, timeScale } = useSimulation();
  const t = reactor.tele();
  const [phase, setPhase] = useState(0);

  // Integrate electrical slip angle from TG-1 speed (2-pole, 50 Hz → 3000 rpm sync).
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let angle = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const tele = reactor.tele();
      const onGrid = (tele.tg_state & tg.BRK1) !== 0;
      if (onGrid || tele.rpm_tg1 <= 1 || timeScale <= 0) {
        if (onGrid) angle = 0;
      } else {
        const rate = (tele.rpm_tg1 - 3000) * 6; // electrical deg/s of slip
        angle += rate * dt * timeScale;
        angle = (((angle + 180) % 360) + 360) % 360 - 180;
      }
      const rounded = Math.round(angle * 10) / 10;
      setPhase((prev) => (prev === rounded ? prev : rounded));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [reactor, timeScale]);

  const onGrid = (t.tg_state & tg.BRK1) !== 0;
  const nearSyncSpeed = t.rpm_tg1 > 2900 && t.rpm_tg1 < 3100;
  const inWindow = nearSyncSpeed && Math.abs(phase) <= 10;

  return (
    <div className="flex-1 min-h-0 flex flex-col px-2.5 pb-2.5 pt-1.5 gap-1.5">
      <div className="flex-1 min-h-0 basis-0">
        <Synchroscope phaseDegrees={phase} generatorName="TG-1" />
      </div>
      <div className="shrink-0 flex items-center justify-center">
        <span className={`status-pill ${onGrid ? 'status-pill--ok' : inWindow ? 'status-pill--warn' : ''}`}>
          {onGrid ? 'TG-1 · On grid' : inWindow ? 'TG-1 · In sync window' : 'TG-1 · Off grid'}
        </span>
      </div>
      <div className="shrink-0 grid grid-cols-2 gap-x-4 gap-y-1.5 pt-2 border-t border-[var(--border)]">
        <Stat label="TG-1 speed" value={`${Math.round(t.rpm_tg1)} rpm`} />
        <Stat label="TG-2 speed" value={`${Math.round(t.rpm_tg2)} rpm`} />
        <Stat label="Grid output" value={`${t.p_electric_mw.toFixed(1)} MWe`} />
        <Stat label="Condenser" value={`${t.vacuum_pct.toFixed(0)}% vac`} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Guided tutorial
// ---------------------------------------------------------------------------

function LiveTutorialBar({
  onSelectTab,
  ackTick,
}: {
  onSelectTab: (tab: StationTab) => void;
  ackTick: number;
}) {
  const { reactor, controls } = useSimulation();
  const t = reactor.tele();
  const [step, setStep] = useState(1);

  const currentStep = TUTORIAL_STEPS[step - 1];

  // Follow the active step with the station deck tab.
  useEffect(() => {
    onSelectTab(currentStep.tab);
  }, [currentStep.tab, onSelectTab]);

  // Auto-advance when the current step's condition becomes true. `ready` is a
  // primitive boolean, so the timer is not reset by the 60 Hz telemetry renders.
  const ready = step < TUTORIAL_TOTAL ? currentStep.check(t, controls, ackTick) : false;
  useEffect(() => {
    if (!ready) return;
    soundEngine.playClick();
    const id = window.setTimeout(() => setStep((s) => Math.min(s + 1, TUTORIAL_TOTAL)), 500);
    return () => window.clearTimeout(id);
  }, [ready, step]);

  const handleNext = useCallback(() => {
    setStep((s) => {
      if (s >= TUTORIAL_TOTAL) return s;
      soundEngine.playClick();
      return s + 1;
    });
  }, []);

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
// ESC modal — scenarios, theme picker, display & audio settings
// ---------------------------------------------------------------------------

interface EscMenuProps {
  isOpen: boolean;
  onClose: () => void;
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
  particles: boolean;
  onParticlesChange: (value: boolean) => void;
  crt: CrtLevel;
  onCrtChange: (level: CrtLevel) => void;
}

function LiveEscModal({ isOpen, onClose, theme, onThemeChange, particles, onParticlesChange, crt, onCrtChange }: EscMenuProps) {
  const { setScenario, setTimeScale, timeScale, scenario } = useSimulation();
  const [selectedScenario, setSelectedScenario] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [volumes, setVolumes] = useState<Record<SoundType, number>>(() => ({ ...DEFAULT_SOUND_VOLUMES }));
  const [masterVolume, setMasterVolume] = useState(85);
  const [reverbMix, setReverbMix] = useState(28);
  const wasOpenRef = useRef(false);
  const savedScaleRef = useRef(1);

  // Pause on open; restore the previous speed on close (do not force 1×).
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      savedScaleRef.current = timeScale > 0 ? timeScale : 1;
      setTimeScale(0);
    } else if (!isOpen && wasOpenRef.current) {
      setTimeScale(savedScaleRef.current > 0 ? savedScaleRef.current : 1);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, setTimeScale, timeScale]);

  useEffect(() => {
    const onFullscreenChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const handleScenario = useCallback(
    (id: string) => {
      setScenario(id);
      setSelectedScenario(id);
      soundEngine.playClick();
    },
    [setScenario],
  );

  const handleMasterVolume = useCallback((value: number) => {
    setMasterVolume(value);
    soundEngine.setVolume(value / 100);
  }, []);

  const handleReverbMix = useCallback((value: number) => {
    setReverbMix(value);
    soundEngine.setReverbMix(value / 100);
  }, []);

  const handleChannelVolume = useCallback((sound: SoundType, value: number) => {
    setVolumes((prev) => ({ ...prev, [sound]: value / 100 }));
    soundEngine.setSoundVolume(sound, value / 100);
  }, []);

  const toggleFullscreen = useCallback(() => {
    soundEngine.playClick();
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, []);

  if (!isOpen) return null;

  const activeScenario = selectedScenario ?? scenario;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="ESC Pause / Scenarios / Settings"
      data-testid="esc-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        {/* Header */}
        <header className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--border)]">
          <div>
            <h2 className="font-mono text-[13px] font-semibold tracking-[0.14em] text-[var(--fg-strong)]">PAUSED — ESC MENU</h2>
            <p className="font-mono text-[10px] text-[var(--muted)] mt-0.5">Scenarios · Theme · Audio · Resume</p>
          </div>
          <button type="button" className="chip-btn" onClick={onClose}>
            Resume
          </button>
        </header>

        {/* Scrollable content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 flex flex-col gap-4">
          {/* Scenarios */}
          <section aria-label="Scenario presets">
            <h3 className="section-label mb-2">Scenarios</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5">
              {SCENARIO_PRESETS.map((s) => (
                <StateButton
                  key={s.id}
                  label={s.label}
                  state={activeScenario === s.id ? 'on' : 'off'}
                  onClick={() => handleScenario(s.id)}
                />
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-[var(--fg-muted)] min-h-[1.2em]">
              {SCENARIO_PRESETS.find((s) => s.id === activeScenario)?.description ?? 'Choose a scenario preset.'}
            </p>
          </section>

          {/* Theme picker */}
          <section aria-label="Theme">
            <h3 className="section-label mb-2">Theme</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5">
              {THEMES.map((th) => {
                const active = theme === th.id;
                return (
                  <button
                    key={th.id}
                    type="button"
                    className={`theme-card ${active ? 'theme-card--active' : ''}`}
                    aria-pressed={active}
                    onClick={() => {
                      onThemeChange(th.id);
                      soundEngine.playClick();
                    }}
                  >
                    <span className="grid grid-cols-2 gap-0.5 shrink-0" aria-hidden="true">
                      <span className="w-3 h-3 rounded-[2px] border border-black/10" style={{ background: th.swatch.bg }} />
                      <span className="w-3 h-3 rounded-[2px] border border-black/10" style={{ background: th.swatch.surface }} />
                      <span className="w-3 h-3 rounded-[2px] border border-black/10" style={{ background: th.swatch.fg }} />
                      <span className="w-3 h-3 rounded-[2px] border border-black/10" style={{ background: th.swatch.accent }} />
                    </span>
                    <span className="flex flex-col items-start leading-tight min-w-0">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--fg)] truncate">
                        {th.label}
                      </span>
                      <span className="font-mono text-[9px] uppercase tracking-wider text-[var(--muted)]">
                        {th.family} · {th.mode}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Display settings */}
          <section aria-label="Display settings">
            <h3 className="section-label mb-2">Display</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="flex items-center justify-between gap-2 rounded-[4px] border border-[var(--border)] bg-[var(--bg2)] px-3 py-2">
                <span className="font-mono text-[11px] text-[var(--fg)]">Fullscreen</span>
                <StateButton
                  label={fullscreen ? 'On' : 'Off'}
                  state={fullscreen ? 'on' : 'off'}
                  onClick={toggleFullscreen}
                  className="w-auto"
                />
              </div>
              <div className="flex items-center justify-between gap-2 rounded-[4px] border border-[var(--border)] bg-[var(--bg2)] px-3 py-2">
                <span className="font-mono text-[11px] text-[var(--fg)]">Dust particles</span>
                <StateButton
                  label={particles ? 'On' : 'Off'}
                  state={particles ? 'on' : 'off'}
                  onClick={() => {
                    onParticlesChange(!particles);
                    soundEngine.playClick();
                  }}
                  className="w-auto"
                />
              </div>
              <div className="flex items-center justify-between gap-2 rounded-[4px] border border-[var(--border)] bg-[var(--bg2)] px-3 py-2">
                <span className="font-mono text-[11px] text-[var(--fg)]">CRT effect</span>
                <div className="seg" role="group" aria-label="CRT effect">
                  {CRT_OPTIONS.map((option) => {
                    const active = crt === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        className={`seg-btn px-1.5 ${active ? 'seg-btn--active' : ''}`}
                        aria-pressed={active}
                        onClick={() => {
                          onCrtChange(option.id);
                          soundEngine.playClick();
                        }}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Audio settings */}
          <section aria-label="Audio settings">
            <h3 className="section-label mb-2">Audio</h3>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <RangeControl label="Master volume" value={masterVolume} onChange={handleMasterVolume} />
              <RangeControl label="Reverb mix" value={reverbMix} onChange={handleReverbMix} accent="var(--warn)" />
            </div>
            <h4 className="section-label mb-1.5">Sound channels</h4>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-x-3 gap-y-2">
              {(SOUND_TYPES as readonly SoundType[]).map((sound) => (
                <RangeControl
                  key={sound}
                  label={sound.replace(/([A-Z])/g, ' $1')}
                  value={volumes[sound] * 100}
                  onChange={(v) => handleChannelVolume(sound, v)}
                />
              ))}
            </div>
          </section>
        </div>

        {/* Footer */}
        <footer className="shrink-0 flex items-center justify-between gap-2 px-4 py-2.5 border-t border-[var(--border)]">
          <span className="font-mono text-[9px] uppercase tracking-wider text-[var(--muted)]">
            ESC or Resume returns to the control room
          </span>
          <button type="button" className="chip-btn chip-btn--accent" onClick={onClose}>
            Resume
          </button>
        </footer>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Console — main control-room layout (inside SimulationProvider)
// ---------------------------------------------------------------------------

interface ConsoleProps {
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
  escOpen: boolean;
  setEscOpen: Dispatch<SetStateAction<boolean>>;
  particles: boolean;
  onParticlesChange: (value: boolean) => void;
  crt: CrtLevel;
  onCrtChange: (level: CrtLevel) => void;
  hud: boolean;
  onToggleHud: () => void;
}

function Console({
  theme,
  onThemeChange,
  escOpen,
  setEscOpen,
  particles,
  onParticlesChange,
  crt,
  onCrtChange,
  hud,
  onToggleHud,
}: ConsoleProps) {
  const { reactor } = useSimulation();
  const t = reactor.tele();
  const [activeTab, setActiveTab] = useState<StationTab>('SIUR');
  const [ackTick, setAckTick] = useState(0);

  const handleAck = useCallback(() => {
    setAckTick((n) => n + 1);
    soundEngine.playAckSilence();
    soundEngine.stopKlaxon();
  }, []);

  const handleTabChange = useCallback((tab: StationTab) => {
    setActiveTab(tab);
    soundEngine.playClick();
  }, []);

  const handleCloseEsc = useCallback(() => setEscOpen(false), [setEscOpen]);

  // Initialize the procedural sound engine once.
  useEffect(() => {
    soundEngine.init().catch(() => {
      // Autoplay policy may reject until the first user gesture; ignore.
    });
  }, []);

  // ESC toggles the pause / settings modal.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setEscOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setEscOpen]);

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col gap-2 p-2 bg-[var(--bg)] text-[var(--fg)] select-none min-h-0 min-w-0">
      {/* ============================ HEADER ============================ */}
      <header className="shrink-0 flex items-center gap-3 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] pl-3 pr-2 py-1.5 min-w-0">
        <div className="shrink-0 flex items-center gap-2.5">
          <div className="brand-mark" aria-hidden="true">
            <span />
          </div>
          <div className="flex flex-col leading-none">
            <span className="font-mono text-[12px] font-bold tracking-[0.18em] text-[var(--fg-strong)]">NUCLEONWEB</span>
            <span className="font-mono text-[8px] uppercase tracking-[0.16em] text-[var(--muted)] mt-1">
              RBMK-1000 · Control room
            </span>
          </div>
        </div>

        <LiveTelemetryBar />

        <div className="shrink-0 flex items-center gap-1.5">
          <SpeedControls />
          <AckSilenceButton onAck={handleAck} />
          <StateButton label="HUD" state={hud ? 'on' : 'off'} onClick={onToggleHud} className="w-auto" />
          <button type="button" className="chip-btn" onClick={() => setEscOpen(true)}>
            ESC
          </button>
        </div>
      </header>

      {/* ============================ MAIN ============================ */}
      <main className="flex-1 min-h-0 grid gap-2 grid-cols-[minmax(260px,0.92fr)_minmax(0,1.62fr)_minmax(280px,1fr)] min-w-0">
        {/* Left: Reactor core + rod banks */}
        <div className="flex flex-col gap-2 min-h-0 min-w-0">
          <Panel title="Reactor core" meta="29 × 29 · 577 CH" className="flex-1" bodyClassName="p-2 gap-2">
            <div className="core-well relative flex-1 min-h-0">
              <LiveRBMKCore />
            </div>
            <CoreLegend />
          </Panel>
          <Panel title="Rod banks" meta={`ORM ${t.orm_rods.toFixed(0)} rods`} className="shrink-0">
            <LiveRodBanks />
          </Panel>
        </div>

        {/* Center: Instruments + station deck */}
        <div className="flex flex-col gap-2 min-h-0 min-w-0">
          <Panel title="Instruments" meta="Live telemetry" className="flex-[1.05] min-h-0">
            <div className="flex-1 min-h-0 grid grid-cols-3 grid-rows-2">
              <LiveAnalogGauges />
            </div>
          </Panel>
          <Panel
            title="Station deck"
            meta={<StationTabs activeTab={activeTab} onChange={handleTabChange} />}
            className="flex-[1.15] min-h-0"
          >
            {activeTab === 'SIUR' && <LiveSIURPanel />}
            {activeTab === 'COOLANT' && <LiveCoolantPanel />}
            {activeTab === 'SIUT' && <LiveTurbinePanel />}
          </Panel>
        </div>

        {/* Right: Annunciators + synchroscope */}
        <div className="flex flex-col gap-2 min-h-0 min-w-0">
          <Panel title="Annunciators" meta="4 banks · 20 tiles" className="shrink-0" bodyClassName="p-1.5">
            <LiveAnnunciatorBank ackTick={ackTick} />
          </Panel>
          <Panel title="Synchroscope" meta="TG-1 · 50 Hz" className="flex-1 min-h-0">
            <LiveSynchroPanel />
          </Panel>
        </div>
      </main>

      {/* ============================ FOOTER ============================ */}
      {hud && <LiveTutorialBar onSelectTab={setActiveTab} ackTick={ackTick} />}

      {/* CRT glass shader (scanlines, grain, dust, vignette) — non-interactive */}
      {crt !== 'off' && <CRTOverlay level={crt} themeKey={theme} />}

      {/* Atmospheric dust overlay — non-interactive */}
      {particles && <AtmosphericOverlay />}

      {/* ESC / settings modal */}
      <LiveEscModal
        isOpen={escOpen}
        onClose={handleCloseEsc}
        theme={theme}
        onThemeChange={onThemeChange}
        particles={particles}
        onParticlesChange={onParticlesChange}
        crt={crt}
        onCrtChange={onCrtChange}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// App — root component
// ---------------------------------------------------------------------------

export default function App() {
  const [escOpen, setEscOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeId>(() => getSavedTheme());
  const [particles, setParticles] = useState(true);
  const [crt, setCrt] = useState<CrtLevel>(() => getSavedCrt());
  const [hud, setHud] = useState(true);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    applyCrt(crt);
  }, [crt]);

  return (
    <SimulationProvider>
      <ErrorBoundary>
        <Console
          theme={theme}
          onThemeChange={setTheme}
          escOpen={escOpen}
          setEscOpen={setEscOpen}
          particles={particles}
          onParticlesChange={setParticles}
          crt={crt}
          onCrtChange={setCrt}
          hud={hud}
          onToggleHud={() => setHud((v) => !v)}
        />
      </ErrorBoundary>
    </SimulationProvider>
  );
}
