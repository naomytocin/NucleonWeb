//! Turbogenerators: steam admission, shaft dynamics, synchronisation,
//! condenser vacuum. Two 500 MW TG lines, lumped as independent units.

import { RBMKParams } from "./params";
import { ControlInputs, ReactorState } from "./state";

/** Per-TG steam draw [kg/s] for the current valve & drum state. */
export function steam_draw(
  p: RBMKParams,
  s: ReactorState,
  c: ControlInputs,
  i: number,
): number {
  const admitted = s.tsv_open[i] && !s.trip[i];
  if (!admitted) {
    return 0.0;
  }
  const pr = Math.max(s.p_drum / p.p_drum_nom, 0.0);
  return (
    Math.min(Math.max(c.gvp[i], 0.0), 1.0) *
    p.tg_steam_cap *
    Math.pow(pr, 0.85)
  );
}

/** Advance both turbogenerator lines by `h` seconds. */
export function step(
  s: ReactorState,
  p: RBMKParams,
  h: number,
  c: ControlInputs,
): void {
  for (let i = 0; i < 2; i++) {
    // --- trip reset (momentary, only below overspeed) -------------------
    if (c.turbine_reset[i] && s.omega[i] < p.tg_omega0 * 1.05) {
      s.trip[i] = false;
    }

    // --- steam admission & mechanical power ------------------------------
    const g = steam_draw(p, s, c, i);
    const vac_fac = p.vac_eff_floor + (1.0 - p.vac_eff_floor) * s.vacuum;
    const w_eff =
      p.tg_work_jkg *
      Math.pow(Math.max(s.p_drum / p.p_drum_nom, 0.0), 0.6) *
      vac_fac;
    const p_mech = g * w_eff;
    s.p_mech[i] = p_mech;

    // --- shaft dynamics ----------------------------------------------------
    if (s.breaker[i]) {
      s.omega[i] = p.tg_omega0;
      const gross = Math.max(p_mech - p.tg_fric_w, 0.0);
      s.p_elec[i] = gross * p.tg_gen_eff;
    } else {
      s.p_elec[i] = 0.0;
      const ratio = s.omega[i] / p.tg_omega0;
      const fric = p.tg_fric_w * ratio * ratio * ratio;
      const dw = (p_mech - fric) / p.tg_inertia;
      s.omega[i] = Math.max(s.omega[i] + h * dw, 0.0);
    }

    // --- protections ---------------------------------------------------------
    if (!s.trip[i] && s.omega[i] > p.tg_omega0 * p.tg_overspeed) {
      s.trip[i] = true;
    }

    // --- synchroniser ----------------------------------------------------------
    if (c.breaker_open[i]) {
      s.breaker[i] = false;
    }
    if (c.breaker_close[i] && !s.breaker[i] && !s.trip[i]) {
      const err = Math.abs(s.omega[i] - p.tg_omega0) / p.tg_omega0;
      if (err <= p.tg_sync_window) {
        s.breaker[i] = true;
      } else {
        s.sync_fail_t = 3.0;
      }
    }
  }

  // --- condenser vacuum ---------------------------------------------------
  const target = c.circulating_water && c.condensate_pumps ? 1.0 : 0.0;
  s.vacuum += ((target - s.vacuum) * h) / p.vacuum_tau;
  s.vacuum = Math.min(Math.max(s.vacuum, 0.0), 1.0);

  if (s.sync_fail_t > 0.0) {
    s.sync_fail_t -= h;
  }
}
