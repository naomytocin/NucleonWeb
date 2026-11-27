//! Physics verification suite: startup, scram, the iodine pit, the positive
//! void coefficient, the graphite-tip scram signature, and determinism.
//!
//! Ported 1:1 from `sim/tests.rs` (Rust) to Vitest. These tests are the
//! acceptance criteria for the plant model — the tutorial (Phase 4) will walk
//! a player through exactly the `cold_start_to_grid` sequence scripted here.

import { describe, it, expect } from "vitest";
import { RBMKParams } from "@/sim/params";
import { Reactor } from "@/sim/reactor";
import {
  alm,
  ControlInputs,
  flags,
  RodCommand,
  Telemetry,
  tg,
} from "@/sim/state";

const DT = 0.05;

function run(r: Reactor, c: ControlInputs, secs: number): void {
  const steps = Math.round(secs / DT);
  for (let i = 0; i < steps; i++) {
    r.step(DT, c);
  }
}

function clamp(x: number, min: number, max: number): number {
  return Math.min(Math.max(x, min), max);
}

// ===========================================================================
// Constructors & steady states
// ===========================================================================

describe("constructors & steady states", () => {
  it("shutdown_states_are_subcritical", () => {
    const p = RBMKParams.standard();

    const cold = Reactor.new_cold_shutdown(p);
    {
      const t = cold.tele();
      expect(
        t.reactivity_pcm < -4000.0 && t.reactivity_pcm > -5500.0,
        `cold shutdown rho = ${t.reactivity_pcm} pcm`,
      ).toBe(true);
    }

    const hot = Reactor.new_hot_standby(p);
    {
      const t = hot.tele();
      expect(t.reactivity_pcm, `hot standby rho = ${t.reactivity_pcm} pcm`).toBeLessThan(-2500.0);
      expect(hot.s.flow, "hot standby should have MCP flow").toBeGreaterThan(5000.0);
    }
  });

  it("steady_power_states_are_consistent", () => {
    const p = RBMKParams.standard();
    for (const frac of [0.06, 0.3, 0.6, 1.0]) {
      const r = Reactor.new_steady_power(p, frac);
      const t = r.tele();
      const expect_mw = 3200.0 * frac;
      expect(
        Math.abs(t.p_thermal_mw - expect_mw) < expect_mw * 0.02,
        `frac ${frac}: thermal ${t.p_thermal_mw} MW`,
      ).toBe(true);
      expect(Math.abs(t.reactivity_pcm) < 30.0, `frac ${frac}: rho ${t.reactivity_pcm} pcm`).toBe(true);
      expect(r.state_is_finite(), `frac ${frac}: non-finite state`).toBe(true);
      if (frac >= 0.2) {
        expect(t.p_electric_mw > 300.0 * frac, `frac ${frac}: MWe ${t.p_electric_mw}`).toBe(true);
        expect(Math.abs(t.rpm_tg1 - 3000.0)).toBeLessThan(1.0);
      }
      // Nominal ORM must sit in the historical operating band (tens of rods).
      if (frac === 1.0) {
        expect(t.orm_rods > 35.0 && t.orm_rods < 90.0, `nominal ORM = ${t.orm_rods}`).toBe(true);
      }
    }
  });

  it("steady_power_energy_balance", () => {
    const p = RBMKParams.standard();
    for (const frac of [0.06, 1.0]) {
      const r = Reactor.new_steady_power(p, frac);
      const c = r.suggested_controls();
      const t0 = r.tele();
      run(r, c, 300.0);
      const t = r.tele();

      expect(r.state_is_finite()).toBe(true);
      expect(
        Math.abs(t.p_thermal_mw - t0.p_thermal_mw) < t0.p_thermal_mw * 0.03,
        `frac ${frac}: thermal drifted ${t0.p_thermal_mw} -> ${t.p_thermal_mw}`,
      ).toBe(true);
      expect(
        Math.abs(t.drum_press_mpa - t0.drum_press_mpa) < 0.15,
        `frac ${frac}: drum pressure drifted`,
      ).toBe(true);
      expect(
        Math.abs(t.drum_level_m - t0.drum_level_m) < 0.1,
        `frac ${frac}: level drifted to ${t.drum_level_m}`,
      ).toBe(true);
      expect((t.alarms & 0xffff) === 0, `frac ${frac}: alarms 0x${t.alarms.toString(16)}`).toBe(true);
    }
  });
});

// ===========================================================================
// Kinetics behaviour
// ===========================================================================

describe("kinetics behaviour", () => {
  it("reactivity_step_gives_positive_period", () => {
    const p = RBMKParams.standard();
    const r = Reactor.new_steady_power(p, 0.5);
    const c = r.suggested_controls();
    c.ar_auto = false; // freeze the regulator so the step is clean
    run(r, c, 60.0);
    const n0 = r.s.n;

    // Withdraw RR by a sliver: ~ +0.1 β worth of reactivity.
    const x = r.s.rod_x[0];
    r.debug_set_rods([x - 0.006, r.s.rod_x[1], r.s.rod_x[2], r.s.rod_x[3]]);
    const rho_jump = r.s.rho;
    expect(rho_jump > 1.0e-4 && rho_jump < 1.5e-3, `jump = ${rho_jump}`).toBe(true);

    // Mid-rise: the period meter must read a positive, sane period.
    run(r, c, 12.0);
    const period_mid = r.s.period_s;
    expect(period_mid > 5.0 && period_mid < 2000.0, `mid-rise period = ${period_mid}`).toBe(true);

    // And the excursion is bounded by feedbacks, not runaway.
    run(r, c, 18.0);
    const growth = r.s.n / n0;
    expect(
      growth > 1.05 && growth < 1.6,
      `30 s growth after +${(rho_jump * 1.0e5).toFixed(0)} pcm: ${growth.toFixed(3)}`,
    ).toBe(true);
  });
});

// ===========================================================================
// Control rods
// ===========================================================================

describe("control rods", () => {
  it("scram_terminates_power_from_full_load", () => {
    const p = RBMKParams.standard();
    const r = Reactor.new_steady_power(p, 1.0);
    const c = r.suggested_controls();
    run(r, c, 60.0);
    expect(r.s.n > 0.85, `plant failed to hold power: n = ${r.s.n}`).toBe(true);

    const t_fuel_0 = r.s.t_fuel;
    c.az5 = true;
    r.step(DT, c);
    c.az5 = false;

    run(r, c, 20.0);
    const t20 = r.tele();
    expect(r.s.az_active).toBe(true);
    expect(
      r.s.rod_x.every((x) => x > 0.999),
      "rods not fully inserted",
    ).toBe(true);
    expect(t20.n_rel < 0.05, `n at 20 s = ${t20.n_rel}`).toBe(true);

    run(r, c, 40.0);
    const t60 = r.tele();
    expect(t60.n_rel < 0.01, `n at 60 s = ${t60.n_rel}`).toBe(true);
    // Decay heat keeps the boilers fed: ~4-7 % of nominal.
    expect(
      t60.p_thermal_mw > 90.0 && t60.p_thermal_mw < 280.0,
      `thermal at 60 s = ${t60.p_thermal_mw} MW`,
    ).toBe(true);
    expect(r.s.t_fuel < t_fuel_0, "fuel should be cooling").toBe(true);
    expect(r.s.fuel_damage).toBe(false);
    expect(r.state_is_finite()).toBe(true);
  });

  it("positive_scram_effect_fires_from_withdrawn_bank", () => {
    const p = RBMKParams.standard();
    const r = Reactor.new_steady_power(p, 1.0);
    const c = r.suggested_controls();

    // 1) Shut down and let temps/voids settle.
    c.az5 = true;
    r.step(DT, c);
    c.az5 = false;
    run(r, c, 400.0);

    // 2) Recreate the 01:23:04 state: xenon pit loaded, bank nearly withdrawn,
    //    reactor barely critical on the tip zone alone. Trim the xenon load
    //    until the plant sits at criticality with the bank at the tip zone.
    c.az_reset = true;
    r.step(DT, c);
    c.az_reset = false;
    r.s.xe135 = 0.576;
    r.debug_set_rods([0.02, 0.02, 0.0, 0.02]);
    for (let i = 0; i < 80; i++) {
      if (Math.abs(r.s.rho) < 3.0e-4) {
        break;
      }
      // rho > 0 -> need more poison (raise X); under-relaxed fixed point.
      r.s.xe135 += (r.s.rho / r.p.w_xenon) * 0.7;
      r.step(DT, c);
    }
    run(r, c, 4.0);
    const n0 = r.s.n;
    const rho0 = r.s.rho;
    expect(Math.abs(rho0) < 1.5e-3, `should be near critical, rho = ${rho0}`).toBe(true);
    expect(n0 > 1.0e-6, `needs RK4 range, n = ${n0}`).toBe(true);
    expect(r.s.rod_x[0] < 0.05, "bank must sit in the tip zone").toBe(true);

    // 3) AZ-5. The graphite tips displace bottom water: reactivity must RISE
    //    and power must increase before the boron column arrives.
    c.az5 = true;
    r.step(DT, c);
    c.az5 = false;

    let max_rho = rho0;
    let max_n = n0;
    for (let i = 0; i < 60; i++) {
      // 3 s
      r.step(DT, c);
      max_rho = Math.max(max_rho, r.s.rho);
      max_n = Math.max(max_n, r.s.n);
    }
    expect(
      max_rho > rho0 + 5.0e-4,
      `no positive scram spike: rho ${rho0.toExponential(2)} -> ${max_rho.toExponential(2)}`,
    ).toBe(true);
    expect(max_n > n0 * 1.08, `power must rise first: ${n0.toExponential(3)} -> ${max_n.toExponential(3)}`).toBe(true);

    run(r, c, 10.0);
    expect(r.s.rho < -2.0e-2, `boron must take over: rho = ${r.s.rho}`).toBe(true);
    expect(r.s.n < n0 * 0.5, "power must ultimately fall").toBe(true);
  });
});

// ===========================================================================
// Xenon-135
// ===========================================================================

describe("xenon-135", () => {
  it("iodine_pit_after_trip", () => {
    const p = RBMKParams.standard();
    const r = Reactor.new_steady_power(p, 1.0);
    const c = r.suggested_controls();
    run(r, c, 60.0);
    const xe_eq = -r.s.rho_xe; // magnitude of equilibrium xenon worth

    c.az5 = true;
    r.step(DT, c);
    c.az5 = false;
    run(r, c, 600.0);

    // Two weeks of ... 14 hours, at 2 s resolution (dormant core: cheap & exact).
    const dt = 2.0;
    const hours = 14.0;
    let peak_xe = 0.0;
    let peak_t = 0.0;
    const steps = Math.floor((hours * 3600.0) / dt);
    for (let i = 0; i < steps; i++) {
      r.step(dt, c);
      const x = -r.s.rho_xe;
      if (x > peak_xe) {
        peak_xe = x;
        peak_t = r.s.t;
      }
      if (i % 2000 === 0) {
        expect(r.state_is_finite()).toBe(true);
      }
    }
    const factor = peak_xe / xe_eq;
    // Trip happened at t ≈ 60 s (after the hold).
    const t_from_trip_h = (peak_t - 60.0) / 3600.0;
    expect(factor > 1.8 && factor < 2.8, `xenon peak factor = ${factor.toFixed(2)} (peak ${peak_xe.toFixed(4)}, eq ${xe_eq.toFixed(4)})`).toBe(true);
    expect(t_from_trip_h > 6.0 && t_from_trip_h < 13.0, `pit peak at ${t_from_trip_h.toFixed(1)} h`).toBe(true);
    expect(r.state_is_finite()).toBe(true);
  });
});

// ===========================================================================
// Thermal-hydraulics & feedbacks
// ===========================================================================

describe("thermal-hydraulics & feedbacks", () => {
  it("pump_trip_excursion_contained_by_feedbacks", () => {
    const p = RBMKParams.standard();
    const r = Reactor.new_steady_power(p, 0.1);
    const c = r.suggested_controls();
    c.ar_auto = false; // pure plant physics: no regulator to save the day
    c.bruk_auto = false;
    c.bruk_valve = 1.0; // give the steam somewhere to go
    run(r, c, 60.0);
    const n0 = r.s.n;
    const void0 = r.s.void_core;

    // Trip two of six MCPs. Flow drops ~25 %, the channels boil harder, and
    // the positive void coefficient pushes power up — the 1983 Ignalina
    // signature. Doppler feedback must eventually contain it.
    c.mcp_run[0] = false;
    c.mcp_run[1] = false;
    let n_max = n0;
    for (let i = 0; i < 3600; i++) {
      // 180 s
      r.step(DT, c);
      n_max = Math.max(n_max, r.s.n);
    }
    expect(n_max > n0 * 1.2, `void-driven power rise expected: ${n0.toFixed(3)} -> ${n_max.toFixed(3)}`).toBe(true);
    expect(n_max < 2.5, `excursion must stay sub-prompt: ${n_max}`).toBe(true);
    expect(r.s.void_core > void0 * 1.2, `void must have grown: ${void0.toFixed(3)} -> ${r.s.void_core}`).toBe(true);
    expect(r.s.fuel_damage, "Doppler must contain a 2-pump trip").toBe(false);
    expect(r.state_is_finite()).toBe(true);
  });

  it("void_reactivity_scales_with_power", () => {
    const p = RBMKParams.standard();
    let prev = 0.0;
    for (const frac of [0.06, 0.3, 1.0]) {
      const r = Reactor.new_steady_power(p, frac);
      const v = r.s.rho_void;
      expect(v > prev, `void worth must grow with power: ${frac}: ${v} <= ${prev}`).toBe(true);
      prev = v;
    }
    // And it must be positive everywhere — the RBMK signature.
    expect(prev > 5.0e-3).toBe(true);
  });

  it("fuel_damage_on_massive_overpower", () => {
    const p = RBMKParams.standard();
    const r = Reactor.new_steady_power(p, 0.35);
    const c = r.suggested_controls();
    c.ar_auto = false;
    run(r, c, 30.0);

    // yank the entire manual bank out at power: prompt excursion.
    r.debug_set_rods([0.0, 0.0, 0.0, 0.0]);
    let damaged = false;
    for (let i = 0; i < 600; i++) {
      r.step(DT, c);
      if (r.s.fuel_damage) {
        damaged = true;
        break;
      }
    }
    expect(damaged, "overpower excursion must latch fuel damage").toBe(true);
    expect(r.s.n <= r.p.n_cap + 1.0e-9).toBe(true);
    expect(r.state_is_finite()).toBe(true);
    const t = r.tele();
    expect((t.flags & flags.FUEL_DAMAGE) !== 0).toBe(true);
    expect((t.alarms & alm.FUEL_DAMAGE) !== 0).toBe(true);
  });
});

// ===========================================================================
// Full mission: cold start to grid synchronisation
// ===========================================================================

describe("full mission", () => {
  it("cold_start_to_grid_synchronization", () => {
    const p = RBMKParams.standard();
    const r = Reactor.new_cold_shutdown(p);
    const c = ControlInputs.default();

    // Plant services.
    c.mcp_run = [true, true, true, true, false, false, false, false];
    c.feed_pump_run = [true, true, true, true];
    c.feed_valve_auto = true;
    c.condensate_pumps = true;
    c.circulating_water = true;
    c.bruk_auto = true;
    c.bruk_setpoint_mpa = 6.5;

    let phase = 0;
    let gvp = 0.0;
    let sp = 0.02;
    const t_end = 4200.0;
    while (r.s.t < t_end) {
      const t = r.tele();

      // RR supervisory trim for all power-operation phases: the manual bank
      // handles the big reactivity swings, the AR trims around the setpoint.
      if (phase >= 2 && phase <= 7) {
        if (r.s.n > sp + 0.02) {
          c.rods[0] = RodCommand.Insert;
        } else if (r.s.n < sp - 0.02) {
          c.rods[0] = RodCommand.Withdraw;
        } else {
          c.rods[0] = RodCommand.Stop;
        }
      }

      // `_ => break` in Rust: any phase outside 0..=7 exits the loop.
      if (phase >= 8) {
        break;
      }

      switch (phase) {
        // 0 — approach criticality on the manual bank.
        case 0:
          if (r.s.rho < 7.0e-4) {
            c.rods[0] = RodCommand.Withdraw;
          } else {
            c.rods[0] = RodCommand.Stop;
          }
          if (r.s.n > 2.0e-4) {
            phase = 1;
          }
          break;
        // 1 — ride the period up, then hand over to the AR with the bank
        //     (and the reactivity balance) settled near zero.
        case 1:
          if (t.period_s < 60.0) {
            c.rods[0] = RodCommand.Insert;
          } else if (t.period_s > 130.0) {
            c.rods[0] = RodCommand.Withdraw;
          } else {
            c.rods[0] = RodCommand.Stop;
          }
          if (r.s.n > 0.02 && r.s.rho < 3.0e-4) {
            phase = 2;
            c.ar_auto = true;
            c.ar_setpoint_rel = r.s.n;
            c.bruk_setpoint_mpa = 2.0; // vent steam while the plant heats
          }
          break;
        // 2 — heatup: ~12 % power, BRU-K holding ~20 bar, drums warming.
        //     RR supervises the big reactivity swings (coolant heatup
        //     releases positive reactivity); the AR trims.
        case 2:
          if (r.s.n > sp - 0.015 && sp < 0.12) {
            sp += 0.0004 * DT;
          }
          c.ar_setpoint_rel = sp;
          if (t.coolant_temp_c > 195.0 && t.drum_press_mpa > 1.8) {
            phase = 3;
          }
          break;
        // 3 — pressurise toward nominal while raising power together.
        case 3:
          c.bruk_setpoint_mpa = Math.min(c.bruk_setpoint_mpa + 0.008 * DT, 6.5);
          if (r.s.n > sp - 0.015 && sp < 0.3) {
            sp += 0.0008 * DT;
          }
          c.ar_setpoint_rel = sp;
          if (t.drum_press_mpa > 4.6 && t.p_thermal_mw > 700.0) {
            phase = 4;
          }
          break;
        // 4 — turbine roll on TG-1.
        case 4:
          c.tsv_open[0] = true;
          if (t.rpm_tg1 < 2900.0) {
            gvp = Math.min(gvp + 0.004, 0.9);
          } else {
            const err = (t.rpm_tg1 - 3000.0) / 3000.0;
            gvp = clamp(gvp - 30.0 * err * DT, 0.0, 0.12);
          }
          c.gvp[0] = gvp;
          if (Math.abs(t.rpm_tg1 - 3000.0) < 11.0) {
            phase = 5;
          }
          break;
        // 5 — synchronise.
        case 5:
          c.gvp[0] = gvp;
          c.breaker_close[0] = true;
          if ((t.tg_state & tg.BRK1) !== 0) {
            phase = 6;
          }
          break;
        // 6 — load up: steam flow + reactor power.
        case 6:
          c.gvp[0] = Math.min(c.gvp[0] + 0.002, 0.85);
          if (r.s.n > sp - 0.015 && sp < 0.5) {
            sp += 0.0008 * DT;
          }
          c.ar_setpoint_rel = sp;
          if (t.p_electric_mw > 200.0) {
            phase = 7;
          }
          break;
        // 7 — stabilise: full drum pressure, ~50 % electrical load.
        case 7:
          c.bruk_setpoint_mpa = Math.min(c.bruk_setpoint_mpa + 0.008 * DT, 6.5);
          c.gvp[0] = Math.min(c.gvp[0] + 0.002, 0.85);
          if (r.s.n > sp - 0.015 && sp < 0.5) {
            sp += 0.0008 * DT;
          }
          c.ar_setpoint_rel = sp;
          if (t.drum_press_mpa > 6.3 && t.p_electric_mw > 280.0) {
            phase = 8;
          }
          break;
        default:
          break;
      }
      r.step(DT, c);
      expect(r.state_is_finite(), `non-finite at t = ${r.s.t}`).toBe(true);
    }

    const t = r.tele();
    expect(phase >= 8, `startup stalled in phase ${phase} at t = ${r.s.t}`).toBe(true);
    expect(r.s.t < 4100.0, "startup took too long").toBe(true);
    expect(r.s.fuel_damage).toBe(false);
    expect(t.fuel_temp_c < 1500.0, `fuel ${t.fuel_temp_c} C`).toBe(true);
    expect(t.drum_press_mpa > 5.9 && t.drum_press_mpa < 7.15, `P = ${t.drum_press_mpa}`).toBe(true);
    expect(t.drum_level_m > 0.5 && t.drum_level_m < 1.95, `level = ${t.drum_level_m}`).toBe(true);
    expect(t.p_electric_mw > 280.0, `MWe = ${t.p_electric_mw}`).toBe(true);
    expect(Math.abs(t.rpm_tg1 - 3000.0) < 1.0, `rpm = ${t.rpm_tg1}`).toBe(true);
    expect(t.void_frac < 0.75, `void = ${t.void_frac}`).toBe(true);
    expect(Math.abs(t.reactivity_pcm) < 350.0, `rho = ${t.reactivity_pcm} pcm`).toBe(true);
    expect(t.orm_rods > 25.0, `ORM = ${t.orm_rods}`).toBe(true);
  });
});

// ===========================================================================
// Determinism & layout
// ===========================================================================

describe("determinism & layout", () => {
  it("deterministic_replay", () => {
    const script = (r: Reactor): number[] => {
      const c = r.suggested_controls();
      const trace: number[] = [];
      for (let i = 0; i < 1200; i++) {
        const t = i * DT;
        if (t < 15.0) {
          c.rods[0] = RodCommand.Withdraw;
        } else if (t < 30.0) {
          c.rods[0] = RodCommand.Insert;
        } else {
          c.rods[0] = RodCommand.Stop;
        }
        if (Math.abs(t - 30.0) < DT * 0.5) {
          c.mcp_run[2] = false;
        }
        r.step(DT, c);
        if (i % 200 === 0) {
          trace.push(...r.tele().as_bytes());
        }
      }
      return trace;
    };

    const a = Reactor.new_steady_power(RBMKParams.standard(), 0.5);
    const b = Reactor.new_steady_power(RBMKParams.standard(), 0.5);
    const ta = script(a);
    const tb = script(b);
    expect(ta.length).toBe(tb.length);
    expect(ta, "identical scripts must produce identical telemetry").toEqual(tb);
  });

  it("telemetry_layout_is_gpu_friendly", () => {
    expect(Telemetry.SIZE).toBe(200);
    const t = new Telemetry();
    expect(t.as_bytes().length).toBe(Telemetry.SIZE);
    expect(t.as_bytes().length).toBe(200);
  });
});
