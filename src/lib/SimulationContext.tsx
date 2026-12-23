//! React context wiring the deterministic RBMK simulation (`@/sim`) into the
//! app shell.
//!
//! Provides scenario presets, operator controls, time compression, a
//! fixed-timestep (60 Hz) `requestAnimationFrame` accumulator, and exponential
//! "actual vs target" smoothing for pump speeds, valve positions, and rod positions.

import React, {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";

import { Reactor } from "@/sim/reactor";
import { RBMKParams } from "@/sim/params";
import { ControlInputs, RodCommand } from "@/sim/state";

// Re-export so consumers can drive rods through `setControl({ rods: [...] })`
// with `RodCommand` without reaching into `@/sim/state` directly.
export { RodCommand };

/** Fixed simulation sub-step [s]; target 60 Hz (16.67 ms per frame). */
const FIXED_DT = 1 / 60;
/** Fallback frame period [ms] when `requestAnimationFrame` is unavailable. */
const FRAME_MS = 1000 / 60;

/** Number of main circulation pumps. */
const MCP_COUNT = 8;
/** Number of feedwater pumps. */
const FEED_COUNT = 4;
/** Number of rod groups. */
const ROD_COUNT = 4;
/** Number of TSV valves. */
const TSV_COUNT = 2;
/** Number of GVP valves. */
const GVP_COUNT = 2;

/** Time constants [s] for exponential approach (actual += (target - actual) * dt / tau).
 *  These represent real-world ramp-up/ramp-down times at 1x time speed.
 *  At higher timeScale, the effective tau scales down (ramps are faster).
 */
const TAU = {
  /** MCP pumps: run-up ~3s, coast-down ~5s */
  mcpStart: 3.0,
  mcpCoast: 5.0,
  /** Feedwater pumps: similar to MCP */
  feedStart: 3.0,
  feedCoast: 5.0,
  /** BRU-K valve: ~3s travel */
  bruk: 3.0,
  /** TSV valves: ~2.5s travel */
  tsv: 2.5,
  /** GVP valves: ~2.5s travel */
  gvp: 2.5,
  /** Control rods (manual): ~2.5s full travel */
  rodManual: 2.5,
  /** Control rods (AZ-5 scram): ~18s full travel (handled in sim) */
  rodScram: 18.0,
} as const;

/** Scenario presets understood by `setScenario` (preset ids and short aliases). */
export type ScenarioName =
  | "cold-shutdown"
  | "hot-standby"
  | "nominal-100"
  | "load-follow-50"
  | "mcp-trip"
  | "turbine-trip"
  | "loss-of-feedwater"
  | "xenon-transient"
  | "cold"
  | "hot"
  | "power50"
  | "xenon1986";

/** Value exposed through {@link SimulationContext}. */
export interface SimulationContextValue {
  /** The live reactor instance (mutated in place by stepping). */
  reactor: Reactor;
  /** Current operator control frame. */
  controls: ControlInputs;
  /** Time compression; 1 = real time, 2/5/10 = compressed, 0 = PAUSE. */
  timeScale: number;
  /** Name of the last scenario preset applied, or `null`. */
  scenario: string | null;
  /** Whether the simulation accumulator is advancing. */
  isRunning: boolean;
  /** Smoothed main-circulation-pump speeds [8], exponential approach to target. */
  mcpActual: number[];
  /** Smoothed feed-pump speeds [4], exponential approach to target. */
  feedActual: number[];
  /** Smoothed BRU-K valve position [0..1]. */
  brukActual: number;
  /** Smoothed TSV valve positions [2], exponential approach to target. */
  tsvActual: number[];
  /** Smoothed GVP valve positions [2], exponential approach to target. */
  gvpActual: number[];
  /** Smoothed control rod positions [4], exponential approach to target. */
  rodActual: number[];

  /** Set time compression (1, 2, 5, 10, or 0 for PAUSE). */
  setTimeScale(scale: number): void;
  /** Apply a scenario preset, resetting the reactor. */
  setScenario(name: string): void;
  /** Merge a partial control frame into `controls`. */
  setControl(partial: Partial<ControlInputs>): void;
  /** Pause the simulation (`isRunning = false`). */
  pause(): void;
  /** Resume the simulation (`isRunning = true`). */
  resume(): void;
  /** Advance the reactor by `dt` seconds with current controls. */
  step(dt: number): void;
}

/** Simulation context; `null` outside a {@link SimulationProvider}. */
export const SimulationContext = React.createContext<SimulationContextValue | null>(
  null,
);

/** Access the simulation context; throws outside a {@link SimulationProvider}. */
export function useSimulation(): SimulationContextValue {
  const ctx = useContext(SimulationContext);
  if (ctx === null) {
    throw new Error("useSimulation must be used within a <SimulationProvider>");
  }
  return ctx;
}

// ---------------------------------------------------------------------------
// Scenario presets
// ---------------------------------------------------------------------------

interface ScenarioSetup {
  reactor: Reactor;
  controls: ControlInputs;
}

/**
 * Build the reactor AND a matching control frame for a scenario preset id.
 * Returns `null` for unknown names so the caller keeps the current plant.
 */
function scenarioSetup(name: string): ScenarioSetup | null {
  const p = RBMKParams.standard();
  let reactor: Reactor;
  switch (name) {
    case "cold-shutdown":
    case "cold":
      return { reactor: Reactor.new_cold_shutdown(p), controls: new ControlInputs() };
    case "hot-standby":
    case "hot": {
      reactor = Reactor.new_hot_standby(p);
      const controls = reactor.suggested_controls();
      controls.feed_pump_run = [false, false, false, false];
      controls.feed_valve_auto = false;
      controls.tsv_open = [false, false];
      controls.breaker_close = [false, false];
      controls.gvp = [0, 0];
      controls.ar_auto = false;
      controls.ar_setpoint_rel = 0;
      controls.bruk_auto = true;
      return { reactor, controls };
    }
    case "nominal-100":
      reactor = Reactor.new_steady_power(p, 1.0);
      return { reactor, controls: reactor.suggested_controls() };
    case "load-follow-50":
    case "power50":
      reactor = Reactor.new_steady_power(p, 0.5);
      return { reactor, controls: reactor.suggested_controls() };
    case "xenon-transient":
    case "xenon1986":
      reactor = Reactor.new_steady_power(RBMKParams.legacy_1986(), 0.5);
      return { reactor, controls: reactor.suggested_controls() };
    case "mcp-trip": {
      reactor = Reactor.new_steady_power(p, 1.0);
      const controls = reactor.suggested_controls();
      controls.mcp_run[0] = false;
      reactor.s.mcp_n[0] = 0;
      return { reactor, controls };
    }
    case "turbine-trip": {
      reactor = Reactor.new_steady_power(p, 1.0);
      const controls = reactor.suggested_controls();
      controls.tsv_open = [false, false];
      controls.gvp = [0, 0];
      controls.breaker_close = [false, false];
      controls.breaker_open = [false, false];
      reactor.s.tsv_open = [false, false];
      reactor.s.breaker = [false, false];
      reactor.s.trip = [true, true];
      reactor.s.omega = [p.tg_omega0 * 0.98, p.tg_omega0 * 0.98];
      return { reactor, controls };
    }
    case "loss-of-feedwater": {
      reactor = Reactor.new_steady_power(p, 1.0);
      const controls = reactor.suggested_controls();
      controls.feed_pump_run = [false, false, false, false];
      controls.feed_valve_auto = false;
      controls.feed_valve = 0;
      reactor.s.feed_n = [0, 0, 0, 0];
      return { reactor, controls };
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Smoothing
// ---------------------------------------------------------------------------

/** Single-value exponential approach. */
function approachScalar(
  actual: number,
  target: number,
  dt: number,
  tau: number,
): number {
  const k = tau > 0 ? dt / tau : 1.0;
  return actual + (target - actual) * k;
}

/** Convert boolean pump switches into a 0/1 target array of length `n`. */
function boolTarget(switches: boolean[] | undefined, n: number): number[] {
  const out = new Array<number>(n).fill(0);
  if (switches) {
    for (let i = 0; i < n; i++) {
      out[i] = switches[i] ? 1 : 0;
    }
  }
  return out;
}

function zeros(n: number): number[] {
  return new Array<number>(n).fill(0);
}

// ---------------------------------------------------------------------------
// rAF shims
// ---------------------------------------------------------------------------

function now(): number {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function scheduleFrame(cb: FrameRequestCallback): number {
  if (typeof requestAnimationFrame === "function") {
    return requestAnimationFrame(cb);
  }
  return window.setTimeout(() => cb(now()), FRAME_MS);
}

function cancelFrame(id: number): void {
  if (typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(id);
  } else {
    window.clearTimeout(id);
  }
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export interface SimulationProviderProps {
  children: ReactNode;
}

/** Provides simulation state + actions to the React tree. */
export function SimulationProvider({ children }: SimulationProviderProps) {
  const [reactor, setReactor] = useState<Reactor>(() =>
    Reactor.new_cold_shutdown(RBMKParams.standard()),
  );
  const [controls, setControls] = useState<ControlInputs>(() =>
    ControlInputs.default(),
  );
  const [timeScale, setTimeScaleState] = useState<number>(1);
  const [scenario, setScenarioState] = useState<string | null>("cold-shutdown");
  const [isRunning, setIsRunning] = useState<boolean>(true);

  // Smoothed actuals (separate from the reactor's own internal smoothing).
  const [mcpActual, setMcpActual] = useState<number[]>(() => zeros(MCP_COUNT));
  const [feedActual, setFeedActual] = useState<number[]>(() =>
    zeros(FEED_COUNT),
  );
  const [brukActual, setBrukActual] = useState<number>(0);
  const [tsvActual, setTsvActual] = useState<number[]>(() => zeros(TSV_COUNT));
  const [gvpActual, setGvpActual] = useState<number[]>(() => zeros(GVP_COUNT));
  const [rodActual, setRodActual] = useState<number[]>(() => zeros(ROD_COUNT));

  // Reactor instances are mutated in place; bump a counter so consumers
  // re-render after `step` / accumulator ticks.
  const [, setTick] = useState<number>(0);
  const forceRender = useCallback(() => setTick((t) => t + 1), []);

  // Latest values for the rAF loop without re-subscribing.
  const reactorRef = useRef<Reactor>(reactor);
  const controlsRef = useRef<ControlInputs>(controls);
  const timeScaleRef = useRef<number>(timeScale);
  const isRunningRef = useRef<boolean>(isRunning);

  useEffect(() => {
    reactorRef.current = reactor;
  }, [reactor]);
  useEffect(() => {
    controlsRef.current = controls;
  }, [controls]);
  useEffect(() => {
    timeScaleRef.current = timeScale;
  }, [timeScale]);
  useEffect(() => {
    isRunningRef.current = isRunning;
  }, [isRunning]);

  // ------------------------------------------------------------------
  // Actions (useState setters wrapped in functions)
  // ------------------------------------------------------------------

  const setTimeScale = useCallback((scale: number) => {
    timeScaleRef.current = scale;
    setTimeScaleState(scale);
  }, []);

  const setScenario = useCallback((name: string) => {
    const setup = scenarioSetup(name);
    if (setup === null) return;
    const { reactor: next, controls: nextControls } = setup;
    reactorRef.current = next;
    controlsRef.current = nextControls;
    setReactor(next);
    setControls(nextControls);
    setScenarioState(name);
    // Re-seat the controls and smoothed actuals on the new plant's state.
    setMcpActual([...next.s.mcp_n]);
    setFeedActual([...next.s.feed_n]);
    setBrukActual(nextControls.bruk_auto ? 0 : nextControls.bruk_valve);
    setTsvActual(next.s.tsv_open.map((open) => (open ? 1 : 0)));
    setGvpActual([...nextControls.gvp]);
    setRodActual([...next.s.rod_x]);
  }, []);

  const setControl = useCallback((partial: Partial<ControlInputs>) => {
    setControls((prev) => {
      // New instance preserving prototype; shallow-merge the partial frame.
      const next = new ControlInputs();
      Object.assign(next, prev, partial);
      return next;
    });
  }, []);

  const pause = useCallback(() => {
    isRunningRef.current = false;
    setIsRunning(false);
  }, []);

  const resume = useCallback(() => {
    isRunningRef.current = true;
    setIsRunning(true);
  }, []);

  const step = useCallback((dt: number) => {
    reactorRef.current.step(dt, controlsRef.current);
    forceRender();
  }, [forceRender]);

  // ------------------------------------------------------------------
  // Fixed-timestep accumulator (target 60 Hz) + smoothing
  // ------------------------------------------------------------------

  useEffect(() => {
    let rafId = 0;
    let cancelled = false;
    let last = now();
    let acc = 0; // accumulated sim time [s], scaled by timeScale

    const loop = () => {
      if (cancelled) return;

      const t = now();
      const elapsed = Math.max(0, (t - last) / 1000); // real seconds
      last = t;

      // --- Fixed-timestep accumulator -------------------------------
      if (isRunningRef.current) {
        // Multiply accumulated time by timeScale for compression; PAUSE (0)
        // adds nothing and does not step.
        acc += elapsed * timeScaleRef.current;

        if (timeScaleRef.current !== 0) {
          // Fixed 1/60 s sub-steps.
          while (acc >= FIXED_DT) {
            reactorRef.current.step(FIXED_DT, controlsRef.current);
            acc -= FIXED_DT;
          }
        }
      } else {
        // Not running: don't accumulate.
        acc = 0;
      }

      // --- Smooth actual vs target ----------------------------------
      // actual += (target - actual) * dt / tau
      // dt here is the frame elapsed time scaled by timeScale (so ramps are faster at higher timeScale)
      const c = controlsRef.current;
      const simDt = elapsed * timeScaleRef.current;

      // MCP pumps
      const mcpTarget = boolTarget(c.mcp_run, MCP_COUNT);
      setMcpActual((prev) => {
        const out = new Array<number>(MCP_COUNT);
        for (let i = 0; i < MCP_COUNT; i++) {
          const tau = mcpTarget[i] > prev[i] ? TAU.mcpStart : TAU.mcpCoast;
          out[i] = approachScalar(prev[i], mcpTarget[i], simDt, tau);
        }
        return out;
      });

      // Feedwater pumps
      const feedTarget = boolTarget(c.feed_pump_run, FEED_COUNT);
      setFeedActual((prev) => {
        const out = new Array<number>(FEED_COUNT);
        for (let i = 0; i < FEED_COUNT; i++) {
          const tau = feedTarget[i] > prev[i] ? TAU.feedStart : TAU.feedCoast;
          out[i] = approachScalar(prev[i], feedTarget[i], simDt, tau);
        }
        return out;
      });

      // BRU-K valve
      // In auto mode, the reactor computes bruk_u internally; we track a mid-position for UI
      // In manual mode, we track the commanded valve position
      setBrukActual((prev) => approachScalar(prev, c.bruk_auto ? 0.5 : c.bruk_valve, simDt, TAU.bruk));

      // TSV valves
      const tsvTarget = [c.tsv_open[0] ? 1 : 0, c.tsv_open[1] ? 1 : 0];
      setTsvActual((prev) =>
        prev.map((val, i) => approachScalar(val, tsvTarget[i], simDt, TAU.tsv)),
      );

      // GVP valves
      const gvpTarget = [c.gvp[0], c.gvp[1]];
      setGvpActual((prev) =>
        prev.map((val, i) => approachScalar(val, gvpTarget[i], simDt, TAU.gvp)),
      );

      // Control rods
      // For manual rods, target is 0 (withdraw) or 1 (insert) based on command
      // For AZ-5 (rod index 2), the reactor handles scram internally; we track reactor's actual rod_x
      const rodTargetArr = [0, 0, 0, 0];
      for (let i = 0; i < ROD_COUNT; i++) {
        if (c.rods[i] === RodCommand.Insert) rodTargetArr[i] = 1;
        else if (c.rods[i] === RodCommand.Withdraw) rodTargetArr[i] = 0;
        else rodTargetArr[i] = reactorRef.current.s.rod_x[i]; // hold: track reactor's actual position
      }
      setRodActual((prev) =>
        prev.map((val, i) => {
          // Use scram tau for AZ group (index 2) if AZ-5 is active
          const tau = i === 2 && reactorRef.current.s.az_active ? TAU.rodScram : TAU.rodManual;
          return approachScalar(val, rodTargetArr[i], simDt, tau);
        }),
      );

      forceRender();

      rafId = scheduleFrame(loop);
    };

    rafId = scheduleFrame(loop);
    return () => {
      cancelled = true;
      cancelFrame(rafId);
    };
  }, [forceRender]);

  // ------------------------------------------------------------------

  const value: SimulationContextValue = {
    reactor,
    controls,
    timeScale,
    scenario,
    isRunning,
    mcpActual,
    feedActual,
    brukActual,
    tsvActual,
    gvpActual,
    rodActual,
    setTimeScale,
    setScenario,
    setControl,
    pause,
    resume,
    step,
  };

  return (
    <SimulationContext.Provider value={value}>
      {children}
    </SimulationContext.Provider>
  );
}

export default SimulationProvider;