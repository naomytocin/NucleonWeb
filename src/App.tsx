import { useEffect, useState } from 'react';
import ErrorBoundary from './components/ErrorBoundary';
import { StateButton } from './components/StateButton';
import {
  AnalogGauge,
  AnnunciatorBank,
  AtmosphericOverlay,
  RBMKCore,
  Synchroscope,
} from './components';
import SIURPanel from './components/SIURPanel';
import CoolantFeedwaterPanel from './components/CoolantFeedwaterPanel';
import TurbineGridPanel from './components/TurbineGridPanel';
import TutorialBar from './components/TutorialBar';
import EscModal from './components/EscModal';
import { SimulationProvider, useSimulation } from './lib/SimulationContext';
import type { Telemetry } from './sim/state';

// ---------------------------------------------------------------------------
// Tier 3 station tabs.
// ---------------------------------------------------------------------------

type StationTab = 'SIUR' | 'COOLANT' | 'SIUT';

const STATION_TABS: readonly { id: StationTab; label: string }[] = [
  { id: 'SIUR', label: '[1] SIUR' },
  { id: 'COOLANT', label: '[2] COOLANT' },
  { id: 'SIUT', label: '[3] SIUT' },
];

// ---------------------------------------------------------------------------
// Guided tutorial (mock 10-step guide).
// ---------------------------------------------------------------------------

const TUTORIAL_TOTAL = 10;
const TUTORIAL_INSTRUCTION =
  'Welcome, operator. Read the telemetry bar, watch the annunciator fascia, then operate station [1] SIUR.';

/** Map live reactor telemetry to the six Tier 2 analog gauges. */
function telemetryGauges(t: Telemetry) {
  return [
    { label: 'Reactivity', value: t.reactivity_pcm, min: -1000, max: 1000, unit: 'pcm' },
    { label: 'Period', value: t.period_s, min: 0, max: 120, unit: 's' },
    { label: 'Thermal Power', value: t.p_thermal_mw, min: 0, max: 3500, unit: 'MWth' },
    { label: 'Neutron Flux', value: t.n_rel * 100, min: 0, max: 120, unit: '%' },
    { label: 'Drum Level', value: t.drum_level_m, min: -0.5, max: 2.4, unit: 'm' },
    { label: 'Drum Pressure', value: t.drum_press_mpa, min: 0, max: 10, unit: 'MPa' },
  ];
}

export default function App() {
  // Tier 3 station selection.
  const [activeTab, setActiveTab] = useState<StationTab>('SIUR');
  // ESC pause / scenarios / settings modal.
  const [escOpen, setEscOpen] = useState(false);

  // ESC key toggles the pause modal.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setEscOpen((open) => !open);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <SimulationProvider>
      <ErrorBoundary>
        <div className="h-screen w-screen overflow-hidden flex flex-col gap-1.5 p-1.5 bg-[#09090b] text-zinc-100 select-none min-h-0 min-w-0">
          {/* ============================ TIER 1 ============================ */}
          <header className="shrink-0 flex flex-col gap-1.5 min-w-0">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-2 py-1.5 rounded border border-zinc-800 bg-zinc-950 min-w-0">
              <div className="text-xs font-mono tracking-widest text-zinc-300 shrink-0">
                NUCLEONWEB — RBMK-1000
              </div>
              <LiveTelemetryBar />
              <SpeedControls />
            </div>
            <div className="shrink-0 min-w-0">
              <LiveAnnunciatorBank />
            </div>
          </header>

          {/* ============================ TIER 2 ============================ */}
          <section className="h-[44%] min-h-0 grid grid-cols-12 gap-1.5">
            <div className="col-span-4 min-h-0 min-w-0">
              <div className="w-full h-full min-h-0 min-w-0">
                <RBMKCore />
              </div>
            </div>
            <div className="col-span-5 min-h-0 min-w-0 grid grid-cols-3 grid-rows-2 gap-1.5">
              <LiveGauges />
            </div>
            <div className="col-span-3 min-h-0 min-w-0 flex flex-col gap-1.5">
              <div className="flex-1 min-h-0 min-w-0">
                <TurbineGridPanel />
              </div>
              <div className="flex-1 min-h-0 min-w-0">
                <Synchroscope phaseDegrees={8} generatorName="TG-1" />
              </div>
            </div>
          </section>

          {/* ============================ TIER 3 ============================ */}
          <section className="flex-1 min-h-0 flex flex-col gap-1.5 min-w-0">
            <div className="h-9 shrink-0 flex items-stretch gap-1.5 min-w-0" role="tablist">
              {STATION_TABS.map((tab) => (
                <StateButton
                  key={tab.id}
                  label={tab.label}
                  state={activeTab === tab.id ? 'on' : 'off'}
                  onClick={() => setActiveTab(tab.id)}
                />
              ))}
            </div>
            <div className="flex-1 min-h-0 min-w-0">
              {activeTab === 'SIUR' && <SIURPanel />}
              {activeTab === 'COOLANT' && <CoolantFeedwaterPanel />}
              {activeTab === 'SIUT' && <TurbineGridPanel />}
            </div>
            <TutorialBar
              step={1}
              total={TUTORIAL_TOTAL}
              instruction={TUTORIAL_INSTRUCTION}
              onNext={() => {}}
              onSkip={() => {}}
            />
          </section>

          {/* Atmospheric overlay */}
          <AtmosphericOverlay />

          {/* ESC pause / scenarios / settings modal */}
          <EscModal isOpen={escOpen} onClose={() => setEscOpen(false)} />
        </div>
      </ErrorBoundary>
    </SimulationProvider>
  );
}

// ---------------------------------------------------------------------------
// Live-wired sub-components (read from SimulationContext).
// ---------------------------------------------------------------------------

function LiveTelemetryBar() {
  const { reactor } = useSimulation()!;
  const t = reactor.tele();

  return (
    <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums min-w-0">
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

function SpeedControls() {
  const { timeScale, setTimeScale } = useSimulation()!;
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

function LiveAnnunciatorBank() {
  const { reactor } = useSimulation()!;
  const a = reactor.tele().alarms;
  const alarmNames = [
    'AZ-5 SCRAM', 'PERIOD < 10S', 'POWER HIGH', 'VOID COEFF +', 'XENON PIT',
    'DRUM LVL LOW', 'DRUM LVL HIGH', 'DRUM PRESS HI', 'CORE FLOW LOW', 'MCP TRIP',
    'FEEDWATER LOW', 'BRU-K OPEN', 'TSV CLOSED', 'TURBINE TRIP', 'OVERSPEED',
    'GRID SYNC OK', 'AR IN AUTO', 'INTERLOCKS BYP', 'CONDENSATE OK', 'CIRC WATER OK',
  ];

  const alarms: Record<string, boolean> = {};
  alarmNames.forEach((name, i) => {
    alarms[name] = Boolean(a & (1 << i));
  });

  const acknowledgeAll = (): void => {};
  const silenceAll = (): void => {};

  return (
    <AnnunciatorBank alarms={alarms} onAck={acknowledgeAll} onSilence={silenceAll} />
  );
}

function LiveGauges() {
  const { reactor } = useSimulation()!;
  const t = reactor.tele();
  const gauges = telemetryGauges(t);

  return (
    <>
      {gauges.map((g) => (
        <div key={g.label} className="min-h-0 min-w-0">
          <AnalogGauge
            label={g.label}
            value={g.value}
            min={g.min}
            max={g.max}
            unit={g.unit}
          />
        </div>
      ))}
    </>
  );
}
