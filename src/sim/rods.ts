//! Control-rod kinematics, worth curves, and the graphite-displacer tip effect.
//!
//! Group semantics (positions normalized 0 = fully withdrawn, 1 = inserted):
//!
//! * **RR** (manual, 139 rods) — player-driven workhorses.
//! * **AR** (automatic, 12 rods) — manual, or slaved to the AR-2 power regulator.
//! * **AZ** (scram, 36 rods) — parked withdrawn, moves only on AZ-5.
//! * **USP** (short, bottom-entry, 24 rods) — player-driven bottom absorbers.

import { RBMKParams } from "./params";
import { ControlInputs, ReactorState, RodCommand } from "./state";

/** Rod group indices. */
export const RR = 0;
export const AR = 1;
export const AZ = 2;
export const USP = 3;
export const GROUPS = 4;

/** Inserted-worth fraction of a rod at position `x` (S-curve, 0..1). */
export function rod_worth_curve(x: number): number {
  return x - Math.sin(2.0 * Math.PI * x) / (2.0 * Math.PI);
}

/**
 * Graphite-tip bump for a rod at position `x`: peaks mid-way through
 * displacing the bottom water gap, zero once the tip zone is passed.
 */
export function rod_tip_bump(x: number, tip_zone: number): number {
  if (x <= 0.0 || x >= tip_zone) {
    return 0.0;
  }
  const s = Math.sin((Math.PI * x) / tip_zone);
  return s * s;
}

/** Reactivity contribution of group `g` at position `x` [Δk/k]. */
export function group_reactivity(p: RBMKParams, g: number, x: number): number {
  return (
    -p.rod_worth[g] * rod_worth_curve(x) +
    p.rod_tip_amp[g] * rod_tip_bump(x, p.rod_tip_zone)
  );
}

/**
 * Operational Reactivity Margin: total *inserted* worth expressed in
 * rod-equivalents (211 rods total).
 */
export function operational_reactivity_margin(
  p: RBMKParams,
  rod_x: number[],
): number {
  const n_rods_total = 211.0;
  let w_sum = 0.0;
  for (let g = 0; g < p.rod_worth.length; g++) {
    w_sum += p.rod_worth[g];
  }
  // `n_rods_total.recip() * sum` (not `sum / n`) to match Rust f64 exactly.
  const w_rod_avg = (1.0 / n_rods_total) * w_sum;
  let inserted = 0.0;
  for (let g = 0; g < GROUPS; g++) {
    inserted += p.rod_worth[g] * rod_worth_curve(rod_x[g]);
  }
  return inserted / w_rod_avg;
}

/** Advance rod positions by `h` seconds: manual commands, AR regulator, AZ-5. */
export function drive(
  s: ReactorState,
  p: RBMKParams,
  h: number,
  c: ControlInputs,
): void {
  // --- AZ-5 edge detection & protections --------------------------------
  if (c.az5 && !s.last_az5) {
    s.az_active = true;
  }
  s.last_az5 = c.az5;
  if (c.az_reset) {
    s.az_active = false; // re-latched immediately if a trip cause persists
  }

  // --- AR regulator ------------------------------------------------------
  // Active only above source range; the regulator does not chase the
  // start-up source (operators bring the reactor critical by hand).
  if (c.ar_auto && !s.az_active && s.n > 0.005) {
    const set = Math.max(c.ar_setpoint_rel, 1.0e-9);
    const err = Math.log(set) - Math.log(Math.max(s.n, 1.0e-9));
    if (Math.abs(err) > p.ar_deadband) {
      s.ar_integral = Math.min(
        Math.max(s.ar_integral + h * p.ar_ki * err, -0.6),
        0.6,
      );
    }
    const u = Math.min(Math.max(p.ar_kp * err + s.ar_integral, -1.0), 1.0);
    s.rod_x[AR] = Math.min(Math.max(s.rod_x[AR] - u * p.ar_speed * h, 0.0), 1.0);
    // u > 0 means power low -> withdraw (x decreases).
  } else {
    s.ar_integral = 0.0;
  }

  // --- manual + scram drives ---------------------------------------------
  for (let g = 0; g < s.rod_x.length; g++) {
    let x = s.rod_x[g];
    let cmd: RodCommand;
    let speed: number;
    if (s.az_active) {
      cmd = RodCommand.Insert;
      speed = p.rod_speed_scram;
    } else if (g === AZ) {
      cmd = RodCommand.Stop;
      speed = 0.0; // scram bank: no manual motion
    } else if (g === AR && c.ar_auto) {
      cmd = RodCommand.Stop;
      speed = 0.0; // already driven above
    } else {
      cmd = c.rods[g];
      speed = p.rod_speed[g];
    }
    switch (cmd) {
      case RodCommand.Stop:
        break;
      case RodCommand.Withdraw:
        x -= speed * h;
        break;
      case RodCommand.Insert:
        x += speed * h;
        break;
    }
    s.rod_x[g] = Math.min(Math.max(x, 0.0), 1.0);
  }

  s.orm = operational_reactivity_margin(p, s.rod_x);
}
