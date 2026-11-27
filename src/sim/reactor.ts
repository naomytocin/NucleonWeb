//! The `Reactor` facade: deterministic stepping, reactivity budget,
//! thermal-hydraulic integration, protections, and plant constructors.

import * as kinetics from "./kinetics";
import { RBMKParams } from "./params";
import * as rods from "./rods";
import {
  alm,
  alarm_name,
  ControlInputs,
  flags,
  ReactorState,
  Telemetry,
  tg,
} from "./state";
import { sat, t_from_enthalpy } from "./steam";
import * as thermal from "./thermal";
import * as turbine from "./turbine";

/** Largest single `step()` chunk [s]. */
const MAX_CHUNK = 0.25;
/** Hard ceiling on `dt` per call [s]. */
const MAX_DT = 5.0;

function clamp(x: number, min: number, max: number): number {
  return Math.min(Math.max(x, min), max);
}

/** An RBMK-1000 unit. Owns the parameter set and the mutable plant state. */
export class Reactor {
  /** Plant parameters (calibration constants). */
  p: RBMKParams;
  /** Mutable plant state. */
  s: ReactorState;

  constructor(p: RBMKParams, s: ReactorState) {
    this.p = p;
    this.s = s;
  }

  // =====================================================================
  // Constructors
  // =====================================================================

  /** Refuelling-floor cold shutdown: 22 °C, atmospheric drums, every rod in. */
  static new_cold_shutdown(p: RBMKParams): Reactor {
    const s = new ReactorState();
    s.n = 1.0e-8;
    s.c_prec = kinetics.precursors_at_equilibrium(p, s.n);
    s.rod_x = [1.0, 1.0, 1.0, 1.0];
    s.t_fuel = 293.0;
    s.t_graph = 293.0;
    s.p_drum = 0.105e6;
    s.l_drum = p.level_nom;
    s.h_dw = 8.4e4;
    s.h_node = [8.4e4, 8.4e4, 8.4e4, 8.4e4];
    for (let i = 0; i < 4; i++) {
      s.t_node[i] = t_from_enthalpy(
        8.4e4,
        s.p_drum,
        p.cp_water_base,
        p.cp_water_slope,
      );
    }
    s.t_cool_avg = (s.t_node[0] + s.t_node[1] + s.t_node[2] + s.t_node[3]) / 4.0;
    s.t_in = s.t_cool_avg;
    s.p_deaer = 0.105e6;
    s.t_fw = sat(s.p_deaer).t_sat;
    s.l_deaer = p.deaer_level_nom;
    const r = new Reactor(p, s);
    r.s.orm = rods.operational_reactivity_margin(r.p, r.s.rod_x);
    r.update_reactivity();
    return r;
  }

  /** Hot shutdown/standby: coolant at saturation, four MCPs running. */
  static new_hot_standby(p: RBMKParams): Reactor {
    const s = new ReactorState();
    s.n = 1.0e-8;
    s.c_prec = kinetics.precursors_at_equilibrium(p, s.n);
    s.rod_x = [1.0, 1.0, 1.0, 1.0];
    s.p_drum = 4.0e6;
    s.l_drum = p.level_nom;
    const sd = sat(s.p_drum);
    s.h_node = [sd.h_f, sd.h_f, sd.h_f, sd.h_f];
    s.t_node = [sd.t_sat, sd.t_sat, sd.t_sat, sd.t_sat];
    s.t_cool_avg = sd.t_sat;
    s.t_in = sd.t_sat;
    s.t_fuel = sd.t_sat + 10.0;
    s.t_graph = sd.t_sat + 5.0;
    for (let i = 0; i < 4; i++) {
      s.mcp_n[i] = 1.0;
    }
    s.flow = thermal.core_flow(s, p);
    s.p_deaer = p.deaer_p_nom;
    s.t_fw = sat(p.deaer_p_nom).t_sat;
    s.l_deaer = p.deaer_level_nom;
    s.vacuum = 1.0;
    s.h_dw = sd.h_f;
    const r = new Reactor(p, s);
    r.s.orm = rods.operational_reactivity_margin(r.p, r.s.rod_x);
    r.update_reactivity();
    return r;
  }

  /** Consistent steady state at `frac` of nominal *thermal* power. */
  static new_steady_power(p: RBMKParams, frac_in: number): Reactor {
    const frac = clamp(frac_in, 0.005, 1.1);
    const p_th = frac * p.p_nominal_w;
    let decay_sum = 0.0;
    for (let j = 0; j < p.decay_frac.length; j++) {
      decay_sum += p.decay_frac[j];
    }
    const p_fiss = p_th / (1.0 + decay_sum);
    const n = p_fiss / p.p_nominal_w;
    const p_drum =
      1.0e6 +
      5.9e6 * Math.pow(clamp(frac / 0.5, 0.0, 1.0), 0.8);

    const s = new ReactorState();
    s.n = n;
    s.c_prec = kinetics.precursors_at_equilibrium(p, n);
    for (let j = 0; j < 3; j++) {
      s.decay_heat[j] = p.decay_frac[j] * p_fiss;
    }
    const [i135, xe135] = kinetics.xenon_at_equilibrium(p, n);
    s.i135 = i135;
    s.xe135 = xe135;
    s.p_drum = p_drum;
    s.l_drum = p.level_nom;
    for (let i = 0; i < 6; i++) {
      s.mcp_n[i] = 1.0;
    }
    s.vacuum = 1.0;
    s.p_deaer = p.deaer_p_nom;
    s.t_fw = sat(p.deaer_p_nom).t_sat;
    s.ar_auto = true;
    s.ar_setpoint_rel = n;

    const sd = sat(p_drum);
    const h_fw = sat(p.deaer_p_nom).h_f;
    // Feedwater flow iterates to the loop's own fixed point.
    let g_fw = p_th / Math.max(sd.h_g - h_fw, 1.0e3);
    let h_dw = sd.h_f;
    let decay_tot = 0.0;
    for (let j = 0; j < s.decay_heat.length; j++) {
      decay_tot += s.decay_heat[j];
    }

    // Fixed-point solve of fuel / graphite / channel profile / void.
    let t_cool = sd.t_sat;
    let t_fuel = sd.t_sat + 200.0;
    let t_graph = sd.t_sat + 150.0;
    let void_core = 0.0;
    let x_exit = 0.0;
    let t_in = sd.t_sat;

    for (let iter = 0; iter < 16; iter++) {
      s.t_graph = t_graph;
      s.flow = thermal.core_flow(s, p);
      const m = Math.max(s.flow, 1.0);
      const h_in = h_dw;
      t_in = t_from_enthalpy(h_in, p_drum, p.cp_water_base, p.cp_water_slope);

      const void_mult = Math.max(
        1.0 - p.g_fuel_void_loss * void_core,
        p.g_fuel_void_floor,
      );
      const flow_mult = clamp(
        0.25 + p.g_fuel_flow_gain * (m / p.m_flow_nom),
        p.g_fuel_flow_floor,
        p.g_fuel_flow_ceiling,
      );
      const g_f = p.g_fuel_0 * void_mult * flow_mult;
      const g_g = p.g_graphite;

      // Steady two-node solve.
      const q_fs = p.fuel_share * p_fiss + p.decay_to_fuel * decay_tot;
      const q_gs =
        (1.0 - p.fuel_share) * p_fiss + (1.0 - p.decay_to_fuel) * decay_tot;
      const denom = g_f + p.g_gap - (p.g_gap * p.g_gap) / (g_g + p.g_gap);
      const numer =
        q_fs + g_f * t_cool + (p.g_gap * (q_gs + g_g * t_cool)) / (g_g + p.g_gap);
      t_fuel = numer / denom;
      t_graph = (q_gs + p.g_gap * t_fuel + g_g * t_cool) / (g_g + p.g_gap);

      const q_fc = g_f * (t_fuel - t_cool);
      const q_gc = g_g * (t_graph - t_cool);
      const q_cool = q_fc + q_gc;

      let h_prev = h_in;
      let t_sum = 0.0;
      let void_sum = 0.0;
      for (let k = 0; k < 4; k++) {
        const hk = clamp(h_prev + (p.heat_shape[k] * q_cool) / m, 2.0e4, 3.0e6);
        if (hk < sd.h_f) {
          s.x_node[k] = 0.0;
          s.a_node[k] = 0.0;
          s.t_node[k] = t_from_enthalpy(
            hk,
            p_drum,
            p.cp_water_base,
            p.cp_water_slope,
          );
        } else {
          const x = Math.min((hk - sd.h_f) / sd.h_fg, p.quality_max);
          s.x_node[k] = x;
          s.t_node[k] = sd.t_sat;
          s.a_node[k] = thermal.void_from_quality(x, p_drum, sd.rho_f, sd.rho_g);
        }
        s.h_node[k] = hk;
        h_prev = hk;
        t_sum += s.t_node[k];
        void_sum += p.void_weight[k] * s.a_node[k];
        if (k === 3) {
          x_exit = s.x_node[k];
        }
      }
      t_cool = t_sum / 4.0;
      void_core = clamp(void_sum, 0.0, 1.0);

      // Drum water mix + feedwater fixed point (g_fw = steam production).
      const g_ret = m * (1.0 - Math.max(x_exit, 0.0));
      const h_ret = x_exit > 1.0e-9 ? sd.h_f : s.h_node[3];
      h_dw = (g_fw * h_fw + g_ret * h_ret) / Math.max(g_fw + g_ret, 1.0);
      const g_new = m * Math.max(x_exit, 0.0);
      g_fw += 0.5 * (g_new - g_fw);
    }

    s.t_fuel = clamp(t_fuel, 250.0, 6000.0);
    s.t_graph = clamp(t_graph, 250.0, 3200.0);
    s.t_cool_avg = t_cool;
    s.t_in = t_in;
    s.void_core = void_core;
    s.x_exit = x_exit;
    s.h_dw = h_dw;

    s.g_steam_prod = s.flow * Math.max(x_exit, 0.0);
    s.g_fw = g_fw;
    s.g_cond = Math.min(g_fw, p.condensate_cap);
    s.feed_n = [1.0, 1.0, 1.0, 1.0];
    const online = frac >= 0.2;
    if (online) {
      s.tsv_open = [true, true];
      s.g_turbine = g_fw;
      s.omega = [p.tg_omega0, p.tg_omega0];
      s.breaker = [true, true];
      const w_eff = p.tg_work_jkg * Math.pow(p_drum / p.p_drum_nom, 0.6);
      const pm = (g_fw / 2.0) * w_eff;
      s.p_mech = [pm, pm];
      const pm_elec = Math.max(pm - p.tg_fric_w, 0.0) * p.tg_gen_eff;
      s.p_elec = [pm_elec, pm_elec];
    } else {
      s.g_bypass = g_fw;
    }

    // Rod bank solved for exact criticality.
    const r = new Reactor(p, s);
    {
      const pp = r.p;
      const dop = pp.alpha_doppler * (r.s.t_fuel - pp.t_ref_fuel);
      const prel = (1.0 + decay_sum) * n;
      const gain = Reactor.void_gain(pp, prel);
      const vr = pp.alpha_void * gain * r.s.void_core;
      const cool = pp.alpha_coolant * (r.s.t_in - pp.t_ref_coolant);
      const gr = pp.alpha_graphite * (r.s.t_graph - pp.t_ref_graphite);
      const xe = -pp.w_xenon * r.s.xe135;
      const need_rod = -(pp.rho_excess + dop + vr + cool + gr + xe);
      let w_total = 0.0;
      for (let g = 0; g < pp.rod_worth.length; g++) {
        w_total += pp.rod_worth[g];
      }
      const f_target = clamp(-need_rod / w_total, 0.0, 1.0);
      const x0 = invert_worth_curve(f_target);
      r.s.rod_x = [x0, x0, x0, x0];
    }
    r.s.orm = rods.operational_reactivity_margin(r.p, r.s.rod_x);
    r.update_reactivity();

    // Settle-and-trim: relax fast states, then re-trim bank to criticality.
    const c = r.suggested_controls();
    for (let i = 0; i < 1800; i++) {
      r.step(0.05, c);
    }
    for (let trim = 0; trim < 3; trim++) {
      const rho_err = r.s.rho;
      let w_eff = 0.0;
      for (let g = 0; g < r.s.rod_x.length; g++) {
        if (g === rods.AZ) {
          continue; // the scram bank stays parked
        }
        const x = r.s.rod_x[g];
        const fp = 1.0 - Math.cos(2.0 * Math.PI * x);
        w_eff += r.p.rod_worth[g] * fp;
      }
      const dx = clamp(rho_err / Math.max(w_eff, 1.0e-6), -0.05, 0.05);
      for (let g = 0; g < r.s.rod_x.length; g++) {
        if (g !== rods.AZ) {
          r.s.rod_x[g] = clamp(r.s.rod_x[g] + dx, 0.0, 1.0);
        }
      }
      r.s.orm = rods.operational_reactivity_margin(r.p, r.s.rod_x);
      r.update_reactivity();
      for (let i = 0; i < 40; i++) {
        r.step(0.05, c);
      }
    }
    return r;
  }

  /** A `ControlInputs` frame consistent with a `new_steady_power` state. */
  suggested_controls(): ControlInputs {
    const s = this.s;
    const p = this.p;
    const pr = Math.pow(Math.max(s.p_drum / p.p_drum_nom, 0.0), 0.85);
    const c = new ControlInputs();
    for (let i = 0; i < 8; i++) {
      c.mcp_run[i] = s.mcp_n[i] > 0.5;
    }
    c.feed_pump_run = [true, true, true, true];
    c.feed_valve_auto = true;
    c.bruk_auto = true;
    c.bruk_setpoint_mpa = s.p_drum / 1.0e6;
    c.tsv_open = [s.tsv_open[0], s.tsv_open[1]];
    if (pr > 1.0e-3) {
      const u = clamp(
        (s.g_turbine + s.g_bypass) / 2.0 / (p.tg_steam_cap * pr),
        0.0,
        1.0,
      );
      c.gvp = [u, u];
    }
    c.breaker_close = [s.breaker[0], s.breaker[1]];
    c.condensate_pumps = true;
    c.circulating_water = true;
    c.ar_auto = s.ar_auto;
    c.ar_setpoint_rel = Math.max(s.ar_setpoint_rel, 1.0e-6);
    return c;
  }

  // =====================================================================
  // Stepping
  // =====================================================================

  /** Advance the plant by `dt` seconds. Deterministic and chunked. */
  step(dt: number, c: ControlInputs): void {
    let rem = clamp(dt, 0.0, MAX_DT);
    while (rem > 1.0e-9) {
      const chunk = Math.min(rem, MAX_CHUNK);
      const n_sub = this.substep_count(chunk);
      const h = chunk / n_sub;
      for (let i = 0; i < n_sub; i++) {
        this.substep(h, c);
      }
      rem -= chunk;
    }
  }

  private substep_count(chunk: number): number {
    // Dormant, deeply subcritical core: exact source-driven equilibrium.
    if (this.s.n < 1.0e-6 && this.s.rho < 0.0) {
      return clamp(Math.ceil(chunk / 0.1), 1, 64);
    }
    const rate = Math.max(
      Math.abs((this.s.rho - this.p.beta_eff) / this.p.gen_time),
      1.0,
    );
    const h_max = clamp(0.35 / rate, 2.0e-3, 1.0 / 120.0);
    return clamp(Math.ceil(chunk / h_max), 1, 512);
  }

  private substep(h: number, c: ControlInputs): void {
    this.step_controls(h, c);
    rods.drive(this.s, this.p, h, c);
    this.update_reactivity();
    kinetics.step(this.s, this.p, h);
    this.step_thermal(h, c);
    turbine.step(this.s, this.p, h, c);
    this.step_safety();
    this.s.t += h;
  }

  // =====================================================================
  // Controls & protections
  // =====================================================================

  /** True when any bypassable automatic AZ-5 cause is present. */
  private protection_demand(): boolean {
    const p = this.p;
    const s = this.s;
    if (s.l_drum < p.trip_level_low) {
      return true;
    }
    if (s.n > p.trip_flow_power && s.flow < p.m_flow_nom * p.trip_flow_frac) {
      return true;
    }
    if (s.n > p.trip_both_tg_power && s.trip[0] && s.trip[1]) {
      return true;
    }
    return false;
  }

  private step_controls(h: number, c: ControlInputs): void {
    const p = this.p;
    const demand = this.protection_demand();
    const s = this.s;

    // --- protections & AZ latch -----------------------------------------
    if (!s.az_active && !c.interlocks_bypass && demand) {
      s.az_active = true;
    }

    // --- mirror discrete switch state -------------------------------------
    s.tsv_open = [c.tsv_open[0], c.tsv_open[1]];
    s.ar_auto = c.ar_auto;
    s.ar_setpoint_rel = c.ar_setpoint_rel;

    // --- main circulation pumps -------------------------------------------
    for (let i = 0; i < 8; i++) {
      const target = c.mcp_run[i] ? 1.0 : 0.0;
      const tau = target > s.mcp_n[i] ? p.mcp_start_tau : p.mcp_coast_tau;
      s.mcp_n[i] = clamp(s.mcp_n[i] + (target - s.mcp_n[i]) * h / tau, 0.0, 1.0);
    }
    s.flow = thermal.core_flow(s, p);

    // --- feed pumps --------------------------------------------------------
    for (let i = 0; i < 4; i++) {
      const target = c.feed_pump_run[i] ? 1.0 : 0.0;
      const tau = target > s.feed_n[i] ? p.feed_start_tau : p.feed_coast_tau;
      s.feed_n[i] = clamp(s.feed_n[i] + (target - s.feed_n[i]) * h / tau, 0.0, 1.0);
    }

    // --- steam offtake -------------------------------------------------------
    const pr = Math.max(s.p_drum / p.p_drum_nom, 0.0);
    const pr085 = Math.pow(pr, 0.85);
    s.g_turbine = 0.0;
    for (let i = 0; i < 2; i++) {
      if (c.tsv_open[i] && !s.trip[i]) {
        s.g_turbine += clamp(c.gvp[i], 0.0, 1.0) * p.tg_steam_cap * pr085;
      }
    }

    let bruk_u: number;
    if (c.bruk_auto) {
      const set = Math.max(c.bruk_setpoint_mpa, 0.08) * 1.0e6;
      const err = s.p_drum - set;
      s.bruk_integral = clamp(s.bruk_integral + h * p.bruk_ki * err, -0.5, 1.2);
      bruk_u = clamp(p.bruk_kp * err + s.bruk_integral, 0.0, 1.0);
    } else {
      s.bruk_integral = 0.0;
      bruk_u = clamp(c.bruk_valve, 0.0, 1.0);
    }
    const vac_ok = Math.min(0.2 + 0.8 * s.vacuum, 1.0);
    s.g_bypass = bruk_u * p.bruk_cap * pr085 * vac_ok;

    if (s.p_drum > p.relief_p_open) {
      s.relief_open = true;
    } else if (s.p_drum < p.relief_p_close) {
      s.relief_open = false;
    }
    s.g_relief = s.relief_open ? p.relief_cap * pr : 0.0;
    s.g_leak = s.fuel_damage ? 500.0 * pr : 0.0;

    // --- feedwater ------------------------------------------------------------
    const steam_demand = s.g_turbine + s.g_bypass + s.g_relief + s.g_leak;
    let avail = 0.0;
    for (let i = 0; i < s.feed_n.length; i++) {
      avail += s.feed_n[i];
    }
    avail *= p.feed_pump_cap;
    const npsh_ok = s.l_deaer > p.feed_npsh_level;
    let u_fw: number;
    if (!npsh_ok) {
      u_fw = 0.0;
    } else if (c.feed_valve_auto) {
      const err = p.level_nom - s.l_drum;
      s.fw_integral = clamp(s.fw_integral + h * p.fw_ki * err, -0.4, 1.2);
      const ff = avail > 1.0 ? p.fw_ff * steam_demand / avail : 0.0;
      u_fw = clamp(p.fw_kp * err + s.fw_integral + ff, 0.0, 1.0);
    } else {
      s.fw_integral = 0.0;
      u_fw = clamp(c.feed_valve, 0.0, 1.0);
    }
    s.g_fw = u_fw * avail;
  }

  // =====================================================================
  // Reactivity
  // =====================================================================

  /** Evaluate the full reactivity budget from the current plant state. */
  update_reactivity(): void {
    const p = this.p;
    const s = this.s;

    let rod = 0.0;
    for (let g = 0; g < rods.GROUPS; g++) {
      rod += rods.group_reactivity(p, g, s.rod_x[g]);
    }
    const dop = p.alpha_doppler * (s.t_fuel - p.t_ref_fuel);
    let decay_sum = 0.0;
    for (let j = 0; j < p.decay_frac.length; j++) {
      decay_sum += p.decay_frac[j];
    }
    const prel = (1.0 + decay_sum) * s.n;
    const gain = Reactor.void_gain(p, prel);
    // Void worth scales with pressure.
    const press_fac = Math.max(
      Math.pow(clamp(s.p_drum / p.p_drum_nom, 0.0, 1.0), p.void_press_exp),
      p.void_press_floor,
    );
    const vr = p.alpha_void * gain * press_fac * s.void_core;
    const cool = p.alpha_coolant * (s.t_in - p.t_ref_coolant);
    const gr = p.alpha_graphite * (s.t_graph - p.t_ref_graphite);
    const xe = -p.w_xenon * s.xe135;

    s.rho_rod = rod;
    s.rho_dop = dop;
    s.rho_void = vr;
    s.rho_cool = cool;
    s.rho_graph = gr;
    s.rho_xe = xe;
    s.rho = clamp(p.rho_excess + rod + dop + vr + cool + gr + xe, -0.2, 0.15);
  }

  /** Void-coefficient power gain multiplier (more positive at low power). */
  private static void_gain(p: RBMKParams, p_rel: number): number {
    const x = clamp(p_rel, 0.0, 1.0);
    return clamp(
      p.void_gain_hi - (p.void_gain_hi - p.void_gain_lo) * x,
      p.void_gain_lo,
      p.void_gain_hi,
    );
  }

  // =====================================================================
  // Thermal-hydraulics
  // =====================================================================

  step_thermal(h: number, c: ControlInputs): void {
    const p = this.p;
    const s = this.s;

    // ---- power ----------------------------------------------------------
    const p_fission = s.n * p.p_nominal_w;
    const p_decay = kinetics.decay_total(s);

    // ---- coolant inlet ---------------------------------------------------
    const sd = sat(s.p_drum);
    const m = Math.max(s.flow, 1.0);
    const h_fw = sat(s.p_deaer).h_f;
    s.t_fw = sat(s.p_deaer).t_sat;
    const h_in = s.h_dw;
    s.t_in = t_from_enthalpy(h_in, s.p_drum, p.cp_water_base, p.cp_water_slope);

    // ---- fuel & graphite nodes ---------------------------------------------
    const cool_fac = thermal.fuel_cooling_factor(s, p);
    const g_f = p.g_fuel_0 * cool_fac * (s.fuel_damage ? 0.55 : 1.0);
    const q_fc = g_f * (s.t_fuel - s.t_cool_avg);
    const q_gap = p.g_gap * (s.t_fuel - s.t_graph);
    const q_gc = p.g_graphite * (s.t_graph - s.t_cool_avg);

    const q_fuel_src = p.fuel_share * p_fission + p.decay_to_fuel * p_decay;
    const q_graph_src =
      (1.0 - p.fuel_share) * p_fission + (1.0 - p.decay_to_fuel) * p_decay;

    s.t_fuel = clamp(
      s.t_fuel + (h * (q_fuel_src - q_fc - q_gap)) / p.c_fuel,
      250.0,
      6000.0,
    );
    s.t_graph = clamp(
      s.t_graph + (h * (q_graph_src + q_gap - q_gc)) / p.c_graphite,
      250.0,
      3200.0,
    );
    s.q_fuel_cool = q_fc;
    s.q_graph_cool = q_gc;

    // ---- channel nodes ---------------------------------------------------------
    const q_cool = q_fc + q_gc;
    let h_prev = h_in;
    for (let k = 0; k < 4; k++) {
      const q_k = p.heat_shape[k] * q_cool;
      const m_k = thermal.node_mass(p, s.a_node[k]);
      const dh = (m * (h_prev - s.h_node[k]) + q_k) / m_k;
      s.h_node[k] = clamp(s.h_node[k] + h * dh, 2.0e4, 3.0e6);
      h_prev = s.h_node[k];
    }

    let t_sum = 0.0;
    let void_sum = 0.0;
    for (let k = 0; k < 4; k++) {
      const hk = s.h_node[k];
      if (hk < sd.h_f) {
        s.x_node[k] = 0.0;
        s.a_node[k] = 0.0;
        s.t_node[k] = t_from_enthalpy(hk, s.p_drum, p.cp_water_base, p.cp_water_slope);
      } else {
        const x = Math.min((hk - sd.h_f) / sd.h_fg, p.quality_max);
        s.x_node[k] = x;
        s.t_node[k] = sd.t_sat;
        s.a_node[k] = thermal.void_from_quality(x, s.p_drum, sd.rho_f, sd.rho_g);
      }
      t_sum += s.t_node[k];
      void_sum += p.void_weight[k] * s.a_node[k];
    }
    s.t_cool_avg = t_sum / 4.0;
    s.void_core = clamp(void_sum, 0.0, 1.0);
    s.x_exit = s.x_node[3];
    s.g_steam_prod = m * Math.max(s.x_exit, 0.0);

    // ---- steam drum: water node, steam space, level ------------------------------
    const g_out = s.g_turbine + s.g_bypass + s.g_relief + s.g_leak;
    const prod = s.g_steam_prod;
    const g_ret = m * (1.0 - Math.max(s.x_exit, 0.0));
    const h_ret = s.x_exit > 1.0e-9 ? sd.h_f : s.h_node[3];
    const g_evap = Math.max(g_out - prod, 0.0);
    const dh_dw =
      (s.g_fw * (h_fw - s.h_dw) +
        g_ret * (h_ret - s.h_dw) -
        g_evap * (sd.h_g - s.h_dw)) /
      p.m_drum_water;
    s.h_dw = clamp(s.h_dw + h * dh_dw, 2.0e4, sd.h_f * 1.02);

    // Steam-space pressure: production vs offtake, latent-heat scaled.
    const dp_dt = ((prod - g_out) * sd.h_g) / p.drum_energy_cap;
    s.p_drum = clamp(s.p_drum + h * dp_dt, 0.08e6, 9.6e6);
    const dl_dt = (s.g_fw - g_out) / p.drum_area - p.swell_coeff * dp_dt;
    s.l_drum = clamp(s.l_drum + h * dl_dt, 0.0, p.level_max);

    // ---- deaerator / condensate ------------------------------------------------------
    s.g_cond = c.condensate_pumps
      ? Math.min(s.g_turbine + s.g_bypass, p.condensate_cap)
      : 0.0;
    const makeup =
      s.l_deaer < p.makeup_level && c.condensate_pumps ? p.makeup_cap : 0.0;
    s.l_deaer = clamp(
      s.l_deaer + (h * (s.g_cond + makeup - s.g_fw)) / p.deaer_area,
      0.0,
      1.6,
    );
    const p_target = c.condensate_pumps ? p.deaer_p_nom : 0.05e6;
    s.p_deaer = clamp(
      s.p_deaer + ((p_target - s.p_deaer) * h) / p.deaer_tau,
      0.02e6,
      1.0e6,
    );

    // ---- fuel damage latch ---------------------------------------------------------------
    if (!s.fuel_damage && (s.t_fuel > p.t_fuel_damage || s.n >= p.n_cap - 0.2)) {
      s.fuel_damage = true;
    }
  }

  // =====================================================================
  // Protections & annunciators
  // =====================================================================

  step_safety(): void {
    const p = this.p;
    const s = this.s;

    let a = 0;
    if (s.az_active) {
      a |= alm.AZ_ACTIVE;
    }
    if (s.fuel_damage) {
      a |= alm.FUEL_DAMAGE | alm.PLANT_CRITICAL;
    }
    if (s.n > 1.0e-4 && s.period_s > 0.0 && s.period_s < p.alm_period) {
      a |= alm.PERIOD_SHORT;
    }
    if (s.n > p.alm_power_high) {
      a |= alm.POWER_HIGH;
    }
    if (s.orm < p.alm_orm_crit) {
      a |= alm.ORM_LOW | alm.ORM_CRITICAL;
    } else if (s.orm < p.alm_orm_low) {
      a |= alm.ORM_LOW;
    }
    if (s.l_drum < p.alm_level_lo_crit) {
      a |= alm.DRUM_LVL_LO | alm.DRUM_LVL_CRIT;
    } else if (s.l_drum < p.alm_level_lo) {
      a |= alm.DRUM_LVL_LO;
    }
    if (s.l_drum > p.alm_level_hi_crit) {
      a |= alm.DRUM_LVL_HI | alm.DRUM_LVL_CRIT;
    } else if (s.l_drum > p.alm_level_hi) {
      a |= alm.DRUM_LVL_HI;
    }
    if (s.p_drum > p.alm_p_hi) {
      a |= alm.DRUM_P_HI;
    }
    if (s.p_drum < p.alm_p_lo_hot && s.t_graph > p.alm_hot_t) {
      a |= alm.DRUM_P_LO;
    }
    if (s.n > p.trip_flow_power && s.flow < p.alm_flow_lo) {
      a |= alm.CORE_FLOW_LO;
    }
    const steam_demand = Math.max(s.g_turbine + s.g_bypass + s.g_relief, 1.0);
    if (s.n > 0.2 && s.g_fw < 0.5 * steam_demand) {
      a |= alm.FW_MISMATCH;
    }
    if (s.l_deaer < 0.3) {
      a |= alm.DEAERATOR_LO;
    }
    if ((s.breaker[0] || s.breaker[1]) && s.vacuum < p.alm_vac_lo) {
      a |= alm.VACUUM_LO;
    }
    if (s.trip[0] || s.trip[1]) {
      a |= alm.TURB_TRIP;
    }
    const over = p.tg_omega0 * p.tg_overspeed;
    if (s.omega[0] > over || s.omega[1] > over) {
      a |= alm.OVERSPEED | alm.PLANT_CRITICAL;
    }
    if (s.sync_fail_t > 0.0) {
      a |= alm.SYNC_FAIL;
    }
    if (s.void_core > p.alm_void_hi && s.n > p.alm_void_power) {
      a |= alm.VOID_HI;
    }
    if (s.t_fuel > p.alm_fuel_hi) {
      a |= alm.FUEL_TEMP_HI;
      if (s.t_fuel > p.t_fuel_damage - 200.0) {
        a |= alm.PLANT_CRITICAL;
      }
    }
    if (s.t_graph > p.alm_graph_hi) {
      a |= alm.GRAPHITE_HI;
    }
    if (s.relief_open) {
      a |= alm.RELIEF_OPEN;
    }
    s.alarms = a;
  }

  // =====================================================================
  // Telemetry & helpers
  // =====================================================================

  /** Fixed-layout telemetry snapshot for the HUD/renderer. */
  tele(): Telemetry {
    const s = this.s;
    const p = this.p;
    const rpm = (w: number): number => Math.fround((w * 60.0) / (2.0 * Math.PI));
    let tg_state = 0;
    for (let i = 0; i < 2; i++) {
      let b_tsv: number;
      let b_brk: number;
      let b_trip: number;
      if (i === 0) {
        b_tsv = tg.TSV1;
        b_brk = tg.BRK1;
        b_trip = tg.TRIP1;
      } else {
        b_tsv = tg.TSV2;
        b_brk = tg.BRK2;
        b_trip = tg.TRIP2;
      }
      if (s.tsv_open[i]) {
        tg_state |= b_tsv;
      }
      if (s.breaker[i]) {
        tg_state |= b_brk;
      }
      if (s.trip[i]) {
        tg_state |= b_trip;
      }
    }
    let mask = 0;
    for (let i = 0; i < s.mcp_n.length; i++) {
      if (s.mcp_n[i] > 0.5) {
        mask |= 1 << i;
      }
    }
    let fmask = 0;
    for (let i = 0; i < s.feed_n.length; i++) {
      if (s.feed_n[i] > 0.5) {
        fmask |= 1 << i;
      }
    }
    let fl = 0;
    if (s.fuel_damage) {
      fl |= flags.FUEL_DAMAGE;
    }
    if (s.az_active) {
      fl |= flags.AZ_ACTIVE;
    }
    if (s.relief_open) {
      fl |= flags.RELIEF_OPEN;
    }
    let mcp_sum = 0.0;
    for (let i = 0; i < s.mcp_n.length; i++) {
      mcp_sum += s.mcp_n[i];
    }
    const mcp_avg = mcp_sum / 8.0;
    const p_decay_total = kinetics.decay_total(s);
    const f = Math.fround;

    const out = new Telemetry();
    out.t = f(s.t);
    out.n_rel = f(s.n);
    out.p_fission_mw = f((s.n * p.p_nominal_w) / 1.0e6);
    out.p_decay_mw = f(p_decay_total / 1.0e6);
    out.p_thermal_mw = f((s.n * p.p_nominal_w + p_decay_total) / 1.0e6);
    out.p_electric_mw = f((s.p_elec[0] + s.p_elec[1]) / 1.0e6);
    out.mwe_tg1 = f(s.p_elec[0] / 1.0e6);
    out.mwe_tg2 = f(s.p_elec[1] / 1.0e6);
    out.rpm_tg1 = rpm(s.omega[0]);
    out.rpm_tg2 = rpm(s.omega[1]);
    out.period_s = f(s.period_s);
    out.reactivity_pcm = f(s.rho * 1.0e5);
    out.rho_rod_pcm = f(s.rho_rod * 1.0e5);
    out.rho_doppler_pcm = f(s.rho_dop * 1.0e5);
    out.rho_void_pcm = f(s.rho_void * 1.0e5);
    out.rho_coolant_pcm = f(s.rho_cool * 1.0e5);
    out.rho_graphite_pcm = f(s.rho_graph * 1.0e5);
    out.rho_xenon_pcm = f(s.rho_xe * 1.0e5);
    out.void_frac = f(s.void_core);
    out.exit_quality = f(s.x_exit);
    out.core_flow_kgs = f(s.flow);
    out.inlet_temp_c = f(s.t_in - 273.15);
    out.coolant_temp_c = f(s.t_cool_avg - 273.15);
    out.fuel_temp_c = f(s.t_fuel - 273.15);
    out.graphite_temp_c = f(s.t_graph - 273.15);
    out.drum_press_mpa = f(s.p_drum / 1.0e6);
    out.drum_level_m = f(s.l_drum);
    out.steam_prod_kgs = f(s.g_steam_prod);
    out.steam_out_kgs = f(s.g_turbine + s.g_bypass + s.g_relief + s.g_leak);
    out.bypass_kgs = f(s.g_bypass);
    out.relief_kgs = f(s.g_relief);
    out.feedwater_kgs = f(s.g_fw);
    out.feedwater_temp_c = f(s.t_fw - 273.15);
    out.deaerator_level_pct = f(clamp((s.l_deaer / 1.6) * 100.0, 0.0, 100.0));
    out.deaerator_press_mpa = f(s.p_deaer / 1.0e6);
    out.condensate_kgs = f(s.g_cond);
    out.mcp_speed_avg = f(mcp_avg);
    out.orm_rods = f(s.orm);
    out.rod_rr = f(s.rod_x[rods.RR]);
    out.rod_ar = f(s.rod_x[rods.AR]);
    out.rod_az = f(s.rod_x[rods.AZ]);
    out.rod_usp = f(s.rod_x[rods.USP]);
    out.ar_setpoint_rel = f(s.ar_setpoint_rel);
    out.vacuum_pct = f(s.vacuum * 100.0);
    out.mcp_mask = mask;
    out.feed_pump_mask = fmask;
    out.tg_state = tg_state;
    out.alarms = s.alarms;
    out.flags = fl;
    out.ar_auto = s.ar_auto ? 1 : 0;
    return out;
  }

  /** Annunciator texts currently active (for the HUD ticker). */
  alarm_list(): string[] {
    const list: string[] = [];
    for (let i = 0; i < 23; i++) {
      if (this.s.alarms & (1 << i)) {
        const name = alarm_name(1 << i);
        if (name !== null) {
          list.push(name);
        }
      }
    }
    return list;
  }

  /** Cheap sanity check used by tests: every float in the state is finite. */
  state_is_finite(): boolean {
    const s = this.s;
    let ok =
      Number.isFinite(s.n) &&
      Number.isFinite(s.rho) &&
      Number.isFinite(s.t_fuel) &&
      Number.isFinite(s.t_graph) &&
      Number.isFinite(s.p_drum) &&
      Number.isFinite(s.l_drum) &&
      Number.isFinite(s.flow) &&
      Number.isFinite(s.void_core) &&
      Number.isFinite(s.i135) &&
      Number.isFinite(s.xe135) &&
      Number.isFinite(s.period_s);
    for (const v of s.c_prec) {
      ok = ok && Number.isFinite(v);
    }
    for (const v of s.decay_heat) {
      ok = ok && Number.isFinite(v);
    }
    for (const v of s.h_node) {
      ok = ok && Number.isFinite(v);
    }
    for (const v of s.t_node) {
      ok = ok && Number.isFinite(v);
    }
    for (const v of s.omega) {
      ok = ok && Number.isFinite(v);
    }
    for (const v of s.p_elec) {
      ok = ok && Number.isFinite(v);
    }
    return ok;
  }

  /** Test/tooling hook: force rod positions directly. */
  debug_set_rods(x: number[]): void {
    this.s.rod_x = [
      clamp(x[0], 0.0, 1.0),
      clamp(x[1], 0.0, 1.0),
      clamp(x[2], 0.0, 1.0),
      clamp(x[3], 0.0, 1.0),
    ];
    this.s.orm = rods.operational_reactivity_margin(this.p, this.s.rod_x);
    this.update_reactivity();
  }
}

/** Invert the S-shaped worth curve on its monotone branch [0.25, 1.0]. */
function invert_worth_curve(f_target: number): number {
  let lo = 0.25;
  let hi = 1.0;
  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (lo + hi);
    if (rods.rod_worth_curve(mid) < f_target) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}
