//! Point neutron kinetics: 6 delayed groups + prompt, RK4 integrated, plus
//! 3-group decay heat and the smoothed period meter.
//!
//! The equations per sub-step (ρ frozen — operator splitting with the thermal
//! solver, error O(h) per sub-step at h ≤ 8.3 ms):
//!
//!   dn/dt = (ρ − β)/Λ · n + Σ λ_i C_i + S
//!   dC_i/dt = β_i/Λ · n − λ_i C_i
//!   dH_j/dt = κ_j · P_fission − H_j/τ_j
//!
//! When the core is deeply subcritical and dormant (`n < 1e-6`), the system is
//! linear with an exact source-driven fixed point `n* = −S·Λ/ρ` — we jump
//! straight to it.

import { RBMKParams } from "./params";
import { ReactorState } from "./state";

/** Neutron power below which the source-equilibrium shortcut engages. */
const SOURCE_RANGE_N = 1.0e-6;
/** Smoothing time constant of the period meter [s]. */
const PERIOD_TAU = 0.6;

function deriv(
  p: RBMKParams,
  rho: number,
  n: number,
  c: number[],
): [number, number[]] {
  const inv_l = 1.0 / p.gen_time;
  const dc: number[] = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
  let dn = (rho - p.beta_eff) * inv_l * n + p.source_n;
  for (let i = 0; i < 6; i++) {
    dc[i] = p.beta_i[i] * inv_l * n - p.lambda_i[i] * c[i];
    dn += p.lambda_i[i] * c[i];
  }
  return [dn, dc];
}

/** Advance kinetics/decay-heat/period by `h` seconds using the frozen `s.rho`. */
export function step(s: ReactorState, p: RBMKParams, h: number): void {
  const rho = s.rho;

  // Exact source-driven equilibrium while dormant.
  if (s.n < SOURCE_RANGE_N && rho < 0.0) {
    const n_star = Math.max(-p.source_n * p.gen_time / rho, 1.0e-15);
    for (let i = 0; i < 6; i++) {
      s.c_prec[i] = (p.beta_i[i] * n_star) / (p.lambda_i[i] * p.gen_time);
    }
    s.n = n_star;
    s.dnln_rate = 0.0;
    s.period_s = 9999.0;
    advance_decay_heat(s, p, h);
    advance_xenon(s, p, h);
    return;
  }

  const n0 = s.n;
  const c0 = s.c_prec.slice();

  const [dn1, dc1] = deriv(p, rho, n0, c0);
  const na = n0 + 0.5 * h * dn1;
  const ca: number[] = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
  for (let i = 0; i < 6; i++) {
    ca[i] = c0[i] + 0.5 * h * dc1[i];
  }

  const [dn2, dc2] = deriv(p, rho, na, ca);
  const nb = n0 + 0.5 * h * dn2;
  const cb: number[] = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
  for (let i = 0; i < 6; i++) {
    cb[i] = c0[i] + 0.5 * h * dc2[i];
  }

  const [dn3, dc3] = deriv(p, rho, nb, cb);
  const nc = n0 + h * dn3;
  const cc: number[] = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
  for (let i = 0; i < 6; i++) {
    cc[i] = c0[i] + h * dc3[i];
  }

  const [dn4, dc4] = deriv(p, rho, nc, cc);

  let n = n0 + (h / 6.0) * (dn1 + 2.0 * dn2 + 2.0 * dn3 + dn4);
  const c = c0.slice();
  for (let i = 0; i < 6; i++) {
    c[i] += (h / 6.0) * (dc1[i] + 2.0 * dc2[i] + 2.0 * dc3[i] + dc4[i]);
  }

  // Guards: physical floor, overpower cap, precursor positivity.
  n = Math.min(Math.max(n, 0.0), p.n_cap);
  for (let i = 0; i < 6; i++) {
    c[i] = Math.max(c[i], 0.0);
  }

  // Smoothed period meter.
  const rate =
    (Math.log(Math.max(n, 1.0e-15)) - Math.log(Math.max(n0, 1.0e-15))) / h;
  const blend = Math.min(h / PERIOD_TAU, 1.0);
  s.dnln_rate += (rate - s.dnln_rate) * blend;
  const per =
    Math.abs(s.dnln_rate) < 1.0e-5
      ? s.dnln_rate < 0.0
        ? -9999.0
        : 9999.0
      : 1.0 / s.dnln_rate;
  s.period_s = Math.min(Math.max(per, -9999.0), 9999.0);

  s.n = n;
  s.c_prec = c;
  advance_decay_heat(s, p, h);
  advance_xenon(s, p, h);
}

/** 3-group decay heat: production follows fission power, exponential decay out. */
function advance_decay_heat(s: ReactorState, p: RBMKParams, h: number): void {
  const p_fission = s.n * p.p_nominal_w;
  for (let j = 0; j < 3; j++) {
    const tau = p.decay_tau[j];
    s.decay_heat[j] += h * (p.decay_frac[j] * p_fission / tau - s.decay_heat[j] / tau);
    if (s.decay_heat[j] < 0.0) {
      s.decay_heat[j] = 0.0;
    }
  }
}

/**
 * Iodine-135 → Xenon-135 chain (normalized: 1.0 = equilibrium at 100 % power):
 *
 *   dI/dt = λ_I (n − I)
 *   dX/dt = ε·λ_I·n + λ_I·I − λ_X·X − σφ₀·n·X
 */
function advance_xenon(s: ReactorState, p: RBMKParams, h: number): void {
  const n = s.n;
  const di = p.lambda_i135 * (n - s.i135);
  const dx =
    p.xe_direct_yield * p.lambda_i135 * n +
    p.lambda_i135 * s.i135 -
    p.lambda_xe135 * s.xe135 -
    p.xe_burnout_rate * n * s.xe135;
  s.i135 = Math.max(s.i135 + h * di, 0.0);
  s.xe135 = Math.max(s.xe135 + h * dx, 0.0);
}

/** Total decay heat [W]. */
export function decay_total(s: ReactorState): number {
  return s.decay_heat[0] + s.decay_heat[1] + s.decay_heat[2];
}

/** Exact precursor equilibrium for a given steady normalized power `n`. */
export function precursors_at_equilibrium(p: RBMKParams, n: number): number[] {
  const c: number[] = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
  for (let i = 0; i < 6; i++) {
    c[i] = (p.beta_i[i] * n) / (p.lambda_i[i] * p.gen_time);
  }
  return c;
}

/** Exact iodine/xenon equilibrium for steady normalized fission power `n`. */
export function xenon_at_equilibrium(p: RBMKParams, n: number): [number, number] {
  const i = n;
  const x =
    (p.lambda_i135 * n * (1.0 + p.xe_direct_yield)) /
    (p.lambda_xe135 + p.xe_burnout_rate * n);
  return [i, x];
}
