//! Coolant-channel mathematics: flow aggregation, quality→void, node states.

import { RBMKParams } from "./params";
import { ReactorState } from "./state";

/** Total core coolant flow [kg/s] from pump speeds + natural circulation. */
export function core_flow(s: ReactorState, p: RBMKParams): number {
  let sum = 0.0;
  for (let i = 0; i < s.mcp_n.length; i++) {
    sum += s.mcp_n[i];
  }
  const forced = Math.min(
    Math.pow(Math.max(sum / p.mcp_ref_count, 0.0), p.flow_exp),
    1.45,
  );
  const hot = Math.min(
    Math.max((s.t_graph - 500.0) / p.nat_circ_span, 0.0),
    1.0,
  );
  return p.m_flow_nom * forced + p.m_flow_nom * p.nat_circ_frac * hot;
}

/**
 * Steam void fraction from quality `x` at drum pressure `p` [Pa].
 *
 * Drift-flux style: `α = 1/(1 + ((1−x)/x)·(ρ_g/ρ_f)·S(x))` with slip
 * `S(x) = 1 + 1.6·exp(−x/0.06)`.
 */
export function void_from_quality(
  x: number,
  _p: number,
  sat_rho_f: number,
  sat_rho_g: number,
): number {
  if (x <= 1.0e-9) {
    return 0.0;
  }
  const xc = Math.min(x, 0.98);
  const slip = 1.0 + 1.6 * Math.exp(-xc / 0.06);
  const r = ((1.0 - xc) / xc) * (sat_rho_g / sat_rho_f) * slip;
  return 1.0 / (1.0 + r);
}

/** Per-node effective coolant mass [kg] — void collapses stored inventory. */
export function node_mass(p: RBMKParams, alpha: number): number {
  return Math.max(
    (p.m_water_core / 4.0) * (1.0 - p.node_void_mass_frac * alpha),
    p.node_mass_floor,
  );
}

/** Fuel→coolant conductance multiplier from void + flow conditions. */
export function fuel_cooling_factor(s: ReactorState, p: RBMKParams): number {
  const void_mult = Math.max(
    1.0 - p.g_fuel_void_loss * s.void_core,
    p.g_fuel_void_floor,
  );
  const flow_rel = s.flow / p.m_flow_nom;
  const flow_mult = Math.min(
    Math.max(0.25 + p.g_fuel_flow_gain * flow_rel, p.g_fuel_flow_floor),
    p.g_fuel_flow_ceiling,
  );
  return void_mult * flow_mult;
}
