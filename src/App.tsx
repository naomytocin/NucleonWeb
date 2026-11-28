import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StateButton } from './components/StateButton';
import { Lever } from './components/Lever';
import {
  AnalogGauge,
  AnnunciatorBank,
  AtmosphericOverlay,
  RBMKCore,
  Synchroscope,
  TutorialBar,
} from './components';
import { SimulationProvider, useSimulation } from './lib/SimulationContext';
import { soundEngine, SoundType, SOUND_TYPES } from './audio/SoundEngine';
import { Telemetry, RodCommand } from './sim/state';
import { SCENARIO_PRESETS } from './components/EscModal';

type StationTab = 'SIUR' | 'COOLANT' | 'SIUT';

const STATION_TABS: readonly { id: StationTab; label: string }[] = [
  { id: 'SIUR', label: 'SIUR' },
  { id: 'COOLANT', label: 'COOLANT' },
  { id: 'SIUT', label: 'SIUT' },
];

const TUTORIAL_TOTAL = 10;

interface TutorialStep {
  tab: StationTab;
  instruction: string;
  target: string;
  check: (t: Telemetry) => boolean;
}

const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    tab: 'SIUR',
    instruction: 'Open AZ-5 SCRAM protection cover',
    target: 'az5-mushroom',
    check: (t) => (t.alarms & 1) !== 0,
  },
  {
    tab: 'SIUR',
    instruction: 'Insert RR rod lever',
    target: 'rod-lever-rr',
    check: (_t) => true,
  },
  {
    tab: 'SIUR',
    instruction: 'Engage AR automatic regulator',
    target: 'ar-auto',
    check: (_t) => true,
  },
  {
    tab: 'COOLANT',
    instruction: 'Start MCP 1',
    target: 'mcp-1',
    check: (_t) => true,
  },
  {
    tab: 'COOLANT',
    instruction: 'Open BRU-K bypass valve lever',
    target: 'bruk-lever',
    check: (_t) => true,
  },
  {
    tab: 'SIUT',
    instruction: 'Open TSV 1',
    target: 'tsv-1',
    check: (_t) => true,
  },
  {
    tab: 'SIUT',
    instruction: 'Close Grid Breaker 1',
    target: 'grid-breaker-1',
    check: (_t) => true,
  },
  {
    tab: 'SIUT',
    instruction: 'Synchronise generator TG-1',
    target: 'synchroscope',
    check: (_t) => true,
  },
  {
    tab: 'SIUR',
    instruction: 'Withdraw AR rod lever',
    target: 'rod-lever-ar',
    check: (_t) => true,
  },
  {
    tab: 'COOLANT',
    instruction: 'Start feedwater pump FW 1',
    target: 'fw-1',
    check: (_t) => true,
  },
];

export default function App() {
  const [escOpen, setEscOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<StationTab>('SIUR');
  const [theme, setTheme] = useState<'gruvbox-dark' | 'gruvbox-light'>(() => {
    const saved = localStorage.getItem('nucleonweb-theme');
    return saved === 'gruvbox-light' ? 'gruvbox-light' : 'gruvbox-dark';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('nucleonweb-theme', theme);
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setEscOpen((open) => !open);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    soundEngine.init().catch(() => {});
  }, []);

  return (
    <SimulationProvider>
      <ErrorBoundary>
        <div data-theme={theme} className="h-screen w-screen overflow-hidden flex flex-col gap-1 p-1 bg-[#1d2021] text-[#fbf1c7] select-none min-h-0 min-w-0">
          {/* Tier 1 — compact header */}
          <header className="shrink-0 flex flex-col gap-1 min-w-0">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded border border-[#504945] bg-[#3c3836] min-w-0">
              <div className="text-xs font-mono tracking-widest text-[#d5c4a1] shrink-0">NUCLEONWEB — RBMK-1000</div>
              <LiveTelemetryBar />
              <div className="flex items-center gap-1 shrink-0">
                <SpeedControls />
                <HUDToggle onToggle={() => {}} />
                <AckSilencePill onAck={() => {}} onSilence={() => {}} />
                <ESCButton onClick={() => setEscOpen(true)} />
              </div>
            </div>
            <LiveAnnunciatorBank />
          </header>

          {/* Tier 2 — main display */}
          <section className="flex-1 min-h-0 grid grid-cols-12 gap-1 min-w-0">
            <div className="col-span-5 min-h-0 min-w-0">
              <div className="w-full h-full min-h-0 min-w-0"><LiveRBMKCore /></div>
            </div>
            <div className="col-span-4 min-h-0 min-w-0 grid grid-cols-2 grid-rows-3 gap-1">
              <LiveAnalogGauges />
            </div>
            <div className="col-span-3 min-h-0 min-w-0 flex flex-col gap-1">
              <div className="flex-1 min-h-0 min-w-0"><LiveTurbineGridPanel /></div>
              <div className="flex-1 min-h-0 min-w-0">
                <div data-tutorial-target="synchroscope">
                  <Synchroscope phaseDegrees={8} generatorName="TG-1" />
                </div>
              </div>
            </div>
          </section>

          {/* Tier 3 — station panels */}
          <section className="h-48 shrink-0 flex flex-col gap-1 min-w-0">
            <div className="h-8 shrink-0 flex items-stretch gap-1 min-w-0" role="tablist">
              {STATION_TABS.map((tab) => (
                <StateButton key={tab.id} label={tab.label} state={activeTab === tab.id ? 'on' : 'off'} onClick={() => setActiveTab(tab.id)} />
              ))}
            </div>
            <div className="flex-1 min-h-0 min-w-0 overflow-hidden">
              {activeTab === 'SIUR' && <LiveSIURPanel />}
              {activeTab === 'COOLANT' && <LiveCoolantFeedwaterPanel />}
              {activeTab === 'SIUT' && <LiveTurbineGridPanel />}
            </div>
            <LiveTutorialBar />
          </section>
          <AtmosphericOverlay />
          <LiveEscModal isOpen={escOpen} onClose={() => setEscOpen(false)} theme={theme} setTheme={setTheme} />
        </div>
      </ErrorBoundary>
    </SimulationProvider>
  );
}

function LiveTelemetryBar() {
  const { reactor } = useSimulation();
  const t = reactor.tele();
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums min-w-0">
      <span className="inline-flex items-baseline gap-1"><span className="text-[#a89984]">MWth</span><span className="text-[#fbf1c7]">{t.p_thermal_mw.toFixed(1)}</span></span>
      <span className="inline-flex items-baseline gap-1"><span className="text-[#a89984]">MWe</span><span className="text-[#fbf1c7]">{t.p_electric_mw.toFixed(1)}</span></span>
      <span className="inline-flex items-baseline gap-1"><span className="text-[#a89984]">Reactivity</span><span className="text-[#fbf1c7]">{t.reactivity_pcm.toFixed(0)}</span></span>
      <span className="inline-flex items-baseline gap-1"><span className="text-[#a89984]">Period</span><span className="text-[#fbf1c7]">{Number.isFinite(t.period_s) && Math.abs(t.period_s) > 9998 ? '∞' : t.period_s.toFixed(1)}</span></span>
      <span className="inline-flex items-baseline gap-1"><span className="text-[#a89984]">Drum Lvl</span><span className="text-[#fbf1c7]">{t.drum_level_m.toFixed(2)}</span></span>
      <span className="inline-flex items-baseline gap-1"><span className="text-[#a89984]">Press</span><span className="text-[#fbf1c7]">{t.drum_press_mpa.toFixed(2)}</span></span>
    </div>
  );
}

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
    <div className="flex items-center gap-1 shrink-0">
      {SPEED_OPTIONS.map((opt) => (
        <StateButton key={opt.label} label={opt.label} state={timeScale === opt.scale ? 'on' : 'off'} onClick={() => setTimeScale(opt.scale)} />
      ))}
    </div>
  );
}

function HUDToggle({ onToggle }: { onToggle: () => void }) {
  return <StateButton label="HUD" state="off" onClick={onToggle} />;
}

function ESCButton({ onClick }: { onClick: () => void }) {
  return <StateButton label="ESC" state="off" onClick={onClick} />;
}

function AckSilencePill({ onAck, onSilence }: { onAck: () => void; onSilence: () => void }) {
  return (
    <button type="button" className="inline-flex items-center justify-center gap-1 rounded border border-[#504945] bg-[#3c3836] px-2 py-1 font-mono text-[10px] text-[#d5c4a1] transition-colors hover:border-[#fabd2f] hover:text-[#fbf1c7] focus:outline-none focus:ring-0" onClick={() => { onAck(); onSilence(); }}>
      <span>ACK/SIL</span>
    </button>
  );
}

function LiveAnnunciatorBank() {
  const { reactor, controls } = useSimulation();
  const t = reactor.tele();
  const simAlarms = t.alarms;

  const alarms: Record<string, boolean> = {};
  const ALARM_TILES = [
    'AZ-5 SCRAM',
    'PERIOD < 10S',
    'POWER HIGH',
    'VOID COEFF +',
    'XENON PIT',
    'DRUM LVL LOW',
    'DRUM LVL HIGH',
    'DRUM PRESS HI',
    'CORE FLOW LOW',
    'MCP TRIP',
    'FEEDWATER LOW',
    'BRU-K OPEN',
    'TSV CLOSED',
    'TURBINE TRIP',
    'OVERSPEED',
    'GRID SYNC OK',
    'AR IN AUTO',
    'INTERLOCKS BYP',
    'CONDENSATE OK',
    'CIRC WATER OK',
  ] as const;

  ALARM_TILES.forEach((name) => {
    if (name === 'AR IN AUTO') {
      alarms[name] = t.ar_auto === 1;
    } else if (name === 'INTERLOCKS BYP') {
      alarms[name] = controls.interlocks_bypass;
    } else if (name === 'GRID SYNC OK') {
      alarms[name] = (t.tg_state & 0b10010) !== 0;
    } else if (name === 'CONDENSATE OK') {
      alarms[name] = controls.condensate_pumps;
    } else if (name === 'CIRC WATER OK') {
      alarms[name] = controls.circulating_water;
    } else {
      alarms[name] = (simAlarms & bitIndex(name)) !== 0;
    }
  });

  return <AnnunciatorBank alarms={alarms} />;
}

function bitIndex(name: string): number {
  const map: Record<string, number> = {
    'AZ-5 SCRAM': 0,
    'PERIOD < 10S': 2,
    'POWER HIGH': 3,
    'VOID COEFF +': 18,
    'XENON PIT': 4,
    'DRUM LVL LOW': 6,
    'DRUM LVL HIGH': 7,
    'DRUM PRESS HI': 9,
    'CORE FLOW LOW': 11,
    'MCP TRIP': 11,
    'FEEDWATER LOW': 12,
    'BRU-K OPEN': 21,
    'TSV CLOSED': 15,
    'TURBINE TRIP': 15,
    'OVERSPEED': 16,
    'GRID SYNC OK': 17,
  };
  return map[name] ?? 0;
}

function LiveAnalogGauges() {
  const { reactor } = useSimulation();
  const t = reactor.tele();
  return (
    <>
      <AnalogGauge label="Reactivity" value={t.reactivity_pcm} min={-1000} max={1000} unit="pcm" dangerZone={{ min: 500, max: 1000 }} readout={t.reactivity_pcm.toFixed(0) + ' pcm'} />
      <AnalogGauge label="Period" value={t.period_s} min={0} max={120} unit="s" dangerZone={{ min: 0, max: 10 }} readout={Number.isFinite(t.period_s) && Math.abs(t.period_s) > 9998 ? '∞' : t.period_s.toFixed(1) + ' s'} />
      <AnalogGauge label="Thermal" value={t.p_thermal_mw} min={0} max={3500} unit="MWth" dangerZone={{ min: 3200, max: 3500 }} readout={t.p_thermal_mw.toFixed(1) + ' MWth'} />
      <AnalogGauge label="Neutron Flux" value={t.n_rel * 100} min={0} max={120} unit="%" dangerZone={{ min: 105, max: 120 }} readout={(t.n_rel * 100).toFixed(2) + '%'} />
      <AnalogGauge label="Drum Level" value={t.drum_level_m} min={-0.5} max={2.4} unit="m" dangerZone={{ min: -0.5, max: 0.2 }} readout={t.drum_level_m.toFixed(2) + ' m'} />
      <AnalogGauge label="Drum Press" value={t.drum_press_mpa} min={0} max={10} unit="MPa" dangerZone={{ min: 7.5, max: 10 }} readout={t.drum_press_mpa.toFixed(2) + ' MPa'} />
    </>
  );
}

function LiveRBMKCore() {
  const { reactor } = useSimulation();
  const t = reactor.tele();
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
  const channelData: Record<string, { void: number; power: number }> = {};
  const voidPct = t.void_frac * 100;
  const powerPerChannel = t.p_fission_mw / 841;
  for (let row = 0; row < 29; row++) {
    for (let col = 0; col < 29; col++) {
      channelData[`${row}-${col}`] = { void: voidPct, power: powerPerChannel };
    }
  }
  return <RBMKCore rodData={rodData} channelData={channelData} />;
}

function LiveTurbineGridPanel() {
  const { reactor, controls, setControl } = useSimulation();
  const t = reactor.tele();
  return (
    <div className="w-full h-full min-h-0 min-w-0 overflow-hidden flex flex-col gap-1 p-1 bg-[#3c3836]/30 border border-[#504945] rounded" aria-label="Turbine & Grid" data-panel="turbine-grid">
      <div className="shrink-0 flex items-center justify-between gap-1">
        <span className="text-[9px] font-mono tracking-widest text-[#d5c4a1]">TURBINE & GRID</span>
        <span className="text-[9px] font-mono text-[#a89984]">SIUT</span>
      </div>
      <div className="flex-1 min-h-0 grid grid-cols-2 gap-1">
        <div className="flex flex-col gap-1 min-h-0">
          <span className="text-[9px] font-mono text-[#a89984] shrink-0">TSV 1&2</span>
          <div className="grid grid-cols-2 gap-1">
            <StateButton label="TSV 1" data-tutorial-target="tsv-1" state={controls.tsv_open[0] ? 'on' : 'off'} onClick={() => setControl({ tsv_open: [true, controls.tsv_open[1]] })} />
            <StateButton label="TSV 2" state={controls.tsv_open[1] ? 'on' : 'off'} onClick={() => setControl({ tsv_open: [controls.tsv_open[0], true] })} />
          </div>
        </div>
        <div className="flex flex-col gap-1 min-h-0">
          <span className="text-[9px] font-mono text-[#a89984] shrink-0">GVP 1&2</span>
          <div className="grid grid-cols-2 gap-1">
            <StateButton label="GVP 1" state={controls.gvp[0] > 0.5 ? 'on' : controls.gvp[0] > 0 ? 'transitioning' : 'off'} onClick={() => { const next = controls.gvp[0] > 0 ? 0 : 1; setControl({ gvp: [next, controls.gvp[1]] }); }} />
            <StateButton label="GVP 2" state={controls.gvp[1] > 0.5 ? 'on' : controls.gvp[1] > 0 ? 'transitioning' : 'off'} onClick={() => { const next = controls.gvp[1] > 0 ? 0 : 1; setControl({ gvp: [controls.gvp[0], next] }); }} />
          </div>
        </div>
        <StateButton label="Reset" state="off" onClick={() => { setControl({ turbine_reset: [true, true] }); soundEngine.playClick(); setTimeout(() => setControl({ turbine_reset: [false, false] }), 50); }} />
        <div className="flex flex-col gap-1 min-h-0">
          <span className="text-[9px] font-mono text-[#a89984] shrink-0">Grid Breakers</span>
          <div className="grid grid-cols-2 gap-1">
            <StateButton label="Bkr 1" data-tutorial-target="grid-breaker-1" state={(t.tg_state & 2) ? 'on' : 'off'} onClick={() => setControl({ breaker_close: [true, controls.breaker_close[1]] })} />
            <StateButton label="Bkr 2" state={(t.tg_state & 16) ? 'on' : 'off'} onClick={() => setControl({ breaker_close: [controls.breaker_close[0], true] })} />
          </div>
        </div>
      </div>
    </div>
  );
}

function LiveSIURPanel() {
  const { reactor, controls, setControl } = useSimulation();
  const t = reactor.tele();
  const handleAz5 = useCallback(() => {
    setControl({ az5: true });
    soundEngine.playScram();
    setTimeout(() => setControl({ az5: false }), 50);
  }, [setControl]);
  const handleRodGroup = useCallback((groupIndex: number, command: RodCommand) => {
    setControl({ rods: controls.rods.map((c, i) => (i === groupIndex ? command : c)) });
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
  const rodStates = controls.rods;
  return (
    <section className="w-full h-full min-h-0 min-w-0 overflow-hidden flex flex-col gap-1 p-1 bg-[#3c3836]/30 border border-[#504945] rounded" aria-label="SIUR — Reactor & Rods" data-panel="siur">
      <header className="shrink-0 flex items-center justify-between gap-1">
        <h2 className="text-[9px] font-mono tracking-widest text-[#d5c4a1]">SIUR — REACTOR & RODS</h2>
        <span className="text-[9px] font-mono text-[#a89984]">STATION 1</span>
      </header>
      <div className="flex-1 min-h-0 grid grid-cols-4 gap-1">
        <div className="col-span-1 flex flex-col items-center justify-center gap-1">
          <div className="az5-cover" data-testid="az5-cover" data-tutorial-target="az5-mushroom" onClick={handleAz5}>
            <div className="az5-cover-latch" />
            <div className={`az5-mushroom ${(t.alarms & 1) ? 'pressed' : ''}`} />
          </div>
          <span className="text-[9px] font-mono text-[#fb4934] tracking-widest">EMERGENCY</span>
        </div>
        <div className="col-span-1 flex flex-col gap-1 min-h-0">
          <span className="text-[9px] font-mono text-[#a89984] shrink-0">ROD LEVERS</span>
          <div className="flex flex-col gap-1">
            <Lever label="RR" data-tutorial-target="rod-lever-rr" state={rodStates[0] === RodCommand.Insert ? 'transitioning' : rodStates[0] === RodCommand.Withdraw ? 'on' : 'off'} value={t.rod_rr} onToggle={() => handleRodGroup(0, rodStates[0] === RodCommand.Insert ? RodCommand.Stop : RodCommand.Insert)} />
            <Lever label="AR" data-tutorial-target="rod-lever-ar" state={rodStates[1] === RodCommand.Insert ? 'transitioning' : rodStates[1] === RodCommand.Withdraw ? 'on' : 'off'} value={t.rod_ar} onToggle={() => handleRodGroup(1, rodStates[1] === RodCommand.Insert ? RodCommand.Stop : RodCommand.Insert)} />
            <Lever label="USP" data-tutorial-target="rod-lever-usp" state={rodStates[3] === RodCommand.Insert ? 'transitioning' : rodStates[3] === RodCommand.Withdraw ? 'on' : 'off'} value={t.rod_usp} onToggle={() => handleRodGroup(3, rodStates[3] === RodCommand.Insert ? RodCommand.Stop : RodCommand.Insert)} />
            <StateButton label="AR AUTO" data-tutorial-target="ar-auto" state={controls.ar_auto ? 'on' : 'off'} onClick={handleArAuto} />
          </div>
        </div>
        <div className="col-span-2 flex flex-col gap-1 min-h-0 overflow-hidden">
          <span className="text-[9px] font-mono text-[#a89984] shrink-0">AR SETPOINT</span>
          <Lever label="AR %" state={controls.ar_auto ? 'on' : 'off'} value={controls.ar_setpoint_rel} onToggle={handleArAuto} />
          <div className="flex items-center justify-between text-[9px] font-mono mt-1">
            <span className="text-[#a89984]">Setpoint</span>
            <span className="tabular-nums text-[#fbf1c7]">{Math.round(controls.ar_setpoint_rel * 100)}%</span>
          </div>
          <input type="range" min={0} max={100} step={1} value={controls.ar_setpoint_rel * 100} onChange={(e) => handleArSetpoint(Number(e.target.value))} aria-label="AR setpoint percent" className="w-full h-1 bg-[#504945] rounded-lg appearance-none cursor-pointer" />
        </div>
      </div>
    </section>
  );
}

function LiveCoolantFeedwaterPanel() {
  const { controls, setControl } = useSimulation();
  const toggleMCP = useCallback((index: number) => {
    setControl({ mcp_run: controls.mcp_run.map((v, i) => (i === index ? !v : v)) });
    soundEngine.playBreakerSwitch(controls.mcp_run[index] === false);
  }, [controls.mcp_run, setControl]);
  const toggleFW = useCallback((index: number) => {
    setControl({ feed_pump_run: controls.feed_pump_run.map((v, i) => (i === index ? !v : v)) });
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
    <section className="w-full h-full min-h-0 min-w-0 overflow-hidden flex flex-col gap-1 p-1 bg-[#3c3836]/30 border border-[#504945] rounded" aria-label="Coolant & Feedwater" data-panel="coolant-feedwater">
      <header className="shrink-0 flex items-center justify-between gap-1">
        <h2 className="text-[9px] font-mono tracking-widest text-[#d5c4a1]">COOLANT & FEEDWATER</h2>
        <span className="text-[9px] font-mono text-[#a89984]">STATION 2</span>
      </header>
      <div className="flex-1 min-h-0 grid grid-cols-4 gap-1">
        <div className="col-span-1 flex flex-col gap-1 min-h-0">
          <span className="text-[9px] font-mono text-[#a89984] shrink-0">AUXILIARY</span>
          <StateButton label="Condensate" state={controls.condensate_pumps ? 'on' : 'off'} onClick={toggleCondensate} />
          <StateButton label="Circ Water" state={controls.circulating_water ? 'on' : 'off'} onClick={toggleCirculating} />
          <StateButton label="BRU-K Auto" state={controls.bruk_auto ? 'on' : 'off'} onClick={toggleBrukAuto} />
        </div>
        <div className="col-span-1 flex flex-col gap-1 min-h-0">
          <span className="text-[9px] font-mono text-[#a89984] shrink-0">BRU-K VALVE</span>
          <Lever label="BRU-K %" data-tutorial-target="bruk-lever" state={controls.bruk_auto ? 'on' : 'off'} value={controls.bruk_valve} onToggle={toggleBrukAuto} />
          <div className="flex items-center justify-between text-[9px] font-mono mt-1">
            <span className="text-[#a89984]">Opening</span>
            <span className="tabular-nums text-[#fbf1c7]">{Math.round(controls.bruk_valve * 100)}%</span>
          </div>
          <input type="range" min={0} max={100} step={1} value={Math.round(controls.bruk_valve * 100)} onChange={(e) => setBrukValve(Number(e.target.value))} aria-label="BRU-K bypass valve opening percent" className="w-full h-1 bg-[#504945] rounded-lg appearance-none cursor-pointer" />
        </div>
        <div className="col-span-1 flex flex-col gap-1 min-h-0">
          <span className="text-[9px] font-mono text-[#a89984] shrink-0">MCPs</span>
          <div className="grid grid-cols-4 gap-1 auto-rows-min">{Array.from({ length: 8 }, (_, i) => (
            <StateButton key={`mcp-${i + 1}`} label={`M${i + 1}`} data-tutorial-target={i === 0 ? 'mcp-1' : undefined} state={controls.mcp_run[i] ? 'on' : 'off'} onClick={() => toggleMCP(i)} />
          ))}</div>
        </div>
        <div className="col-span-1 flex flex-col gap-1 min-h-0">
          <span className="text-[9px] font-mono text-[#a89984] shrink-0">FEEDWATER</span>
          <div className="flex flex-col gap-1">{Array.from({ length: 4 }, (_, i) => (
            <StateButton key={`fw-${i + 1}`} label={`FW${i + 1}`} data-tutorial-target={i === 0 ? 'fw-1' : undefined} state={controls.feed_pump_run[i] ? 'on' : 'off'} onClick={() => toggleFW(i)} />
          ))}</div>
        </div>
      </div>
    </section>
  );
}

function LiveTutorialBar() {
  const { reactor } = useSimulation();
  const t = reactor.tele();
  const [step, setStep] = useState(1);
  const [activeTab, setActiveTab] = useState<StationTab>('SIUR');
  const autoAdvanceRef = useRef(false);
  const currentStep = TUTORIAL_STEPS[step - 1];

  useEffect(() => {
    if (currentStep.tab !== activeTab) setActiveTab(currentStep.tab);
  }, [currentStep.tab, activeTab]);

  useEffect(() => {
    document.querySelectorAll('[data-tutorial-active="true"]').forEach((el) => {
      el.removeAttribute('data-tutorial-active');
    });
    if (currentStep.target) {
      const el = document.querySelector(`[data-tutorial-target="${currentStep.target}"]`);
      if (el) el.setAttribute('data-tutorial-active', 'true');
    }
  }, [currentStep.target]);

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
    <TutorialBar step={step} total={TUTORIAL_TOTAL} instruction={currentStep.instruction} target={currentStep.target} onNext={handleNext} onSkip={handleSkip} />
  );
}


function LiveEscModal({ isOpen, onClose, theme, setTheme }: { isOpen: boolean; onClose: () => void; theme: 'gruvbox-dark' | 'gruvbox-light'; setTheme: (v: 'gruvbox-dark' | 'gruvbox-light') => void }) {
  const { setScenario, setTimeScale } = useSimulation();
  const [activeScenario, setActiveScenario] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [particles, setParticles] = useState(true);
  const [volumes, setVolumes] = useState<Record<SoundType, number>>({
    hum: 0.15, hvac: 0.08, turbine: 0.22, click: 0.5, relay: 0.55, servo: 0.35,
    geiger: 0.6, klaxon: 0.45, breakerSwitch: 0.7, motorizedValve: 0.5,
    rodDrive: 0.4, scram: 0.8, sliderDetent: 0.25, alarmChime: 0.6, ackSilence: 0.3,
  });
  const [masterVolume, setMasterVolume] = useState(0.85);
  const [reverbMix, setReverbMix] = useState(0.28);
  useEffect(() => {
    if (isOpen) setTimeScale(0);
    else setTimeScale(1);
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="ESC Pause / Scenarios / Settings" data-testid="esc-modal" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-3xl max-h-[90vh] min-h-0 flex flex-col gap-2 p-3 rounded border border-[#504945] bg-[#282828] text-[#fbf1c7] shadow-2xl overflow-hidden">
        <header className="shrink-0 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-mono text-sm tracking-widest text-[#fbf1c7]">PAUSED — ESC MENU</h2>
            <p className="font-mono text-[9px] text-[#a89984]">Scenarios · Settings · Resume</p>
          </div>
          <div className="flex items-center gap-1">
            <span className="font-mono text-[9px] px-1.5 py-0.5 rounded border border-[#fabd2f]/50 bg-[#d79921]/30 text-[#fabd2f]">PAUSE</span>
            <StateButton label="Close" state="off" onClick={onClose} />
          </div>
        </header>
        <section aria-label="Scenario presets" className="flex-1 min-h-0 overflow-auto">
          <h3 className="font-mono text-[9px] tracking-widest text-[#a89984] mb-1">SCENARIOS</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-1 mb-2">
            {SCENARIO_PRESETS.map((s) => (
              <StateButton key={s.id} label={s.label} state={activeScenario === s.id ? 'on' : 'off'} onClick={() => handleScenario(s.id)} />
            ))}
          </div>
          <p className="font-mono text-[9px] text-[#a89984] min-h-[1em]">{SCENARIO_PRESETS.find((s) => s.id === activeScenario)?.description ?? 'Choose a scenario preset.'}</p>
        </section>
        <section aria-label="Display & Audio" className="flex-1 min-h-0 overflow-auto">
          <h3 className="font-mono text-[9px] tracking-widest text-[#a89984] mb-1">DISPLAY & AUDIO</h3>
          <div className="grid grid-cols-2 gap-2 mb-2">
            <div className="flex items-center justify-between p-1 rounded border border-[#504945] bg-[#3c3836]">
              <span className="font-mono text-[9px] text-[#a89984]">Fullscreen</span>
              <StateButton label={fullscreen ? 'ON' : 'OFF'} state={fullscreen ? 'on' : 'off'} onClick={() => {
                setFullscreen((v) => !v);
                soundEngine.playClick();
                if (!fullscreen) {
                  document.documentElement.requestFullscreen?.().catch(() => {});
                } else {
                  document.exitFullscreen?.();
                }
              }} />
            </div>
            <div className="flex items-center justify-between p-1 rounded border border-[#504945] bg-[#3c3836]">
              <span className="font-mono text-[9px] text-[#a89984]">Particles</span>
              <StateButton label={particles ? 'ON' : 'OFF'} state={particles ? 'on' : 'off'} onClick={() => { setParticles((v) => !v); soundEngine.playClick(); }} />
            </div>
            <div className="flex items-center justify-between p-1 rounded border border-[#504945] bg-[#3c3836]">
              <span className="font-mono text-[9px] text-[#a89984]">Theme</span>
              <StateButton label={theme === 'gruvbox-dark' ? 'DARK' : 'LIGHT'} state={theme === 'gruvbox-dark' ? 'on' : 'off'} onClick={() => { setTheme(theme === 'gruvbox-dark' ? 'gruvbox-light' : 'gruvbox-dark'); soundEngine.playClick(); }} />
            </div>
          </div>
          <div className="mb-2">
            <label className="flex items-center justify-between text-[9px] font-mono text-[#a89984] mb-0.5">
              <span>MASTER VOLUME</span>
              <span className="tabular-nums text-[#fbf1c7]">{Math.round(masterVolume * 100)}%</span>
            </label>
            <input type="range" min={0} max={100} step={1} value={Math.round(masterVolume * 100)} onChange={(e) => handleMasterVolumeChange(Number(e.target.value) / 100)} className="w-full h-1 bg-[#fabd2f] rounded-lg appearance-none cursor-pointer" />
          </div>
          <div className="mb-2">
            <label className="flex items-center justify-between text-[9px] font-mono text-[#a89984] mb-0.5">
              <span>REVERB MIX</span>
              <span className="tabular-nums text-[#fbf1c7]">{Math.round(reverbMix * 100)}%</span>
            </label>
            <input type="range" min={0} max={100} step={1} value={Math.round(reverbMix * 100)} onChange={(e) => handleReverbMixChange(Number(e.target.value) / 100)} className="w-full h-1 bg-[#d79921] rounded-lg appearance-none cursor-pointer" />
          </div>
          <h4 className="font-mono text-[9px] tracking-widest text-[#a89984] mb-1">SOUND CHANNELS</h4>
          <div className="grid grid-cols-2 gap-1">
            {(SOUND_TYPES as SoundType[]).map((sound) => (
              <div key={sound} className="flex flex-col gap-0.5">
                <label className="flex items-center justify-between text-[9px] font-mono text-[#a89984]">
                  <span>{sound.toUpperCase()}</span>
                  <span className="tabular-nums text-[#fbf1c7]">{Math.round(volumes[sound] * 100)}%</span>
                </label>
                <input type="range" min={0} max={100} step={1} value={Math.round(volumes[sound] * 100)} onChange={(e) => handleVolumeChange(sound, Number(e.target.value) / 100)} className="w-full h-1 bg-[#83a598] rounded-lg appearance-none cursor-pointer" />
              </div>
            ))}
          </div>
        </section>
        <footer className="shrink-0 flex items-center justify-end gap-1">
          <StateButton label="Close" state="on" onClick={onClose} />
        </footer>
      </div>
    </div>
  );
}

