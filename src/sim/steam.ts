//! Saturated steam/water properties — compact table fits, no external crates.
//!
//! A 12-point saturated-water table (0.1–10 MPa) with linear interpolation.

/** Saturated water/steam properties at pressure `p`. */
export class SatProps {
  /** Saturation temperature [K]. */
  t_sat: number;
  /** Saturated liquid enthalpy h_f [J/kg]. */
  h_f: number;
  /** Saturated vapour enthalpy h_g [J/kg]. */
  h_g: number;
  /** Latent heat h_fg [J/kg]. */
  h_fg: number;
  /** Saturated liquid density ρ_f [kg/m³]. */
  rho_f: number;
  /** Saturated vapour density ρ_g [kg/m³]. */
  rho_g: number;

  constructor(
    t_sat: number,
    h_f: number,
    h_g: number,
    h_fg: number,
    rho_f: number,
    rho_g: number,
  ) {
    this.t_sat = t_sat;
    this.h_f = h_f;
    this.h_g = h_g;
    this.h_fg = h_fg;
    this.rho_f = rho_f;
    this.rho_g = rho_g;
  }
}

// pressure [MPa], T_sat [K], h_f, h_g [kJ/kg], ρ_f, ρ_g [kg/m³]
const P_MPA: readonly number[] = [
  0.1, 0.5, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0,
];
const T_SAT: readonly number[] = [
  372.76, 424.98, 453.03, 485.53, 507.01, 523.5, 537.09, 548.63, 558.84,
  568.16, 576.95, 584.15,
];
const H_F: readonly number[] = [
  417.44, 640.1, 762.68, 908.79, 1008.4, 1087.3, 1154.5, 1213.7, 1267.5,
  1316.6, 1363.7, 1407.6,
];
const H_G: readonly number[] = [
  2675.5, 2748.7, 2778.1, 2799.5, 2804.2, 2801.4, 2794.3, 2784.6, 2772.6,
  2758.0, 2742.9, 2725.5,
];
const RHO_F: readonly number[] = [
  958.4, 915.0, 887.0, 852.0, 822.0, 799.0, 775.0, 755.0, 737.0, 717.0, 702.0,
  688.0,
];
const RHO_G: readonly number[] = [
  0.5977, 2.669, 5.147, 10.04, 15.0, 20.09, 25.35, 30.83, 36.53, 42.51, 48.79,
  55.46,
];

/** Linear interpolation inside a monotone table, clamped at both ends. */
export function interp(
  x: number,
  xs: readonly number[],
  ys: readonly number[],
): number {
  if (x <= xs[0]) {
    return ys[0];
  }
  if (x >= xs[11]) {
    return ys[11];
  }
  let i = 0;
  while (xs[i + 1] < x) {
    i += 1;
  }
  const t = (x - xs[i]) / (xs[i + 1] - xs[i]);
  return ys[i] + t * (ys[i + 1] - ys[i]);
}

/** Saturated properties at pressure `p` [Pa]. */
export function sat(p: number): SatProps {
  const pm = Math.min(Math.max(p / 1.0e6, 0.1), 10.0);
  const h_f = interp(pm, P_MPA, H_F) * 1.0e3;
  const h_g = interp(pm, P_MPA, H_G) * 1.0e3;
  return new SatProps(
    interp(pm, P_MPA, T_SAT),
    h_f,
    h_g,
    h_g - h_f,
    interp(pm, P_MPA, RHO_F),
    interp(pm, P_MPA, RHO_G),
  );
}

/** Liquid water specific heat [J/(kg·K)] — linear fit, 293–700 K. */
export function cp_water(t: number, cp_base: number, cp_slope: number): number {
  return cp_base + cp_slope * Math.min(Math.max(t - 300.0, 0.0), 400.0);
}

/**
 * Temperature [K] of subcooled liquid with enthalpy `h` at pressure `p`.
 *
 * For `h ≥ h_f` the answer is simply `T_sat`. Below it we integrate backwards
 * with the (locally constant) specific heat.
 */
export function t_from_enthalpy(
  h: number,
  p: number,
  cp_base: number,
  cp_slope: number,
): number {
  const s = sat(p);
  if (h >= s.h_f) {
    return s.t_sat;
  }
  // March down in 25 K slices so the varying cp stays honest.
  let t = s.t_sat;
  let h_rem = s.h_f - h;
  for (let i = 0; i < 64; i++) {
    if (h_rem <= 0.0) {
      break;
    }
    const cp = cp_water(t, cp_base, cp_slope);
    const step = Math.min(25.0, h_rem / cp);
    t -= step;
    h_rem -= cp * step;
    if (t < 260.0) {
      return 260.0;
    }
  }
  return t;
}
