//! Simulation state, player/operator controls, telemetry snapshot, annunciators.

/** A control-rod drive command for one rod group. */
export enum RodCommand {
  /** Hold position. */
  Stop = 0,
  /** Drive out of the core (toward x = 0). */
  Withdraw = 1,
  /** Drive into the core (toward x = 1). */
  Insert = 2,
}

/**
 * One operator input frame. The game fills this every tick; the simulation is
 * a pure function of `(state, controls, dt)`.
 *
 * Rod groups are indexed `[RR, AR, AZ, USP]`; the dedicated AZ (scram) group
 * ignores its manual command — it is parked withdrawn and only driven by AZ-5.
 */
export class ControlInputs {
  /** Momentary AZ-5 emergency protection button (edge-triggered). */
  az5 = false;
  /** Manual rod commands per group. */
  rods: RodCommand[] = [
    RodCommand.Stop,
    RodCommand.Stop,
    RodCommand.Stop,
    RodCommand.Stop,
  ];
  /** Automatic regulator engaged (AR-2 power regulator). */
  ar_auto = false;
  /** AR fission-power setpoint (1.0 = nominal fission power). */
  ar_setpoint_rel = 0.0;

  /** Main circulation pump run switches (8 pumps). */
  mcp_run: boolean[] = [
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
  ];
  /** Feedwater pump run switches (4 pumps). */
  feed_pump_run: boolean[] = [false, false, false, false];
  /** Drum level controller engaged for the feed valves. */
  feed_valve_auto = false;
  /** Manual feed-valve opening (0..1), used when not in automatic. */
  feed_valve = 0.0;

  /** BRU-K bypass-to-condenser automatic pressure controller engaged. */
  bruk_auto = false;
  /** Manual BRU-K opening (0..1). */
  bruk_valve = 0.0;
  /** BRU-K automatic pressure setpoint. */
  bruk_setpoint_mpa = 0.0;

  /** Turbine stop valve (TSV) switches — steam admission per TG. */
  tsv_open: boolean[] = [false, false];
  /** Governor (control) valve openings per TG (0..1). */
  gvp: number[] = [0.0, 0.0];
  /** Momentary generator breaker close request per TG. */
  breaker_close: boolean[] = [false, false];
  /** Generator breaker open request per TG (load rejection). */
  breaker_open: boolean[] = [false, false];
  /** Momentary turbine trip reset per TG. */
  turbine_reset: boolean[] = [false, false];

  /** Condensate extraction pumps (feed the deaerator). */
  condensate_pumps = false;
  /** Turbine condenser circulating-water pumps. */
  circulating_water = false;
  /** Momentary AZ-5 latch reset (only accepted when trip causes are clear). */
  az_reset = false;
  /** Senior-engineer bypass of the automatic AZ-5 protections. Your call. */
  interlocks_bypass = false;

  /** Default (all-zero / all-stop) control frame. */
  static default(): ControlInputs {
    return new ControlInputs();
  }
}

/** Complete plant state. */
export class ReactorState {
  /** Simulated plant time [s] since initialisation. */
  t = 0.0;

  // ---- point kinetics -----------------------------------------------------
  /** Normalized fission power (1.0 = nominal fission power). */
  n = 1.0e-8;
  /** Delayed neutron precursor "concentrations" per group [normalized]. */
  c_prec: number[] = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
  /** Decay-heat group power [W]. */
  decay_heat: number[] = [0.0, 0.0, 0.0];
  /** Iodine-135 inventory [normalized: 1.0 = equilibrium at 100 % power]. */
  i135 = 0.0;
  /** Xenon-135 inventory [same normalization as `i135`]. */
  xe135 = 0.0;

  // ---- reactivity budget (last evaluated) ----------------------------------
  /** Total reactivity [Δk/k]. */
  rho = -0.1;
  /** Rod contribution (incl. tip effect) [Δk/k]. */
  rho_rod = 0.0;
  /** Doppler contribution [Δk/k]. */
  rho_dop = 0.0;
  /** Void contribution [Δk/k]. */
  rho_void = 0.0;
  /** Subcooled-coolant contribution [Δk/k]. */
  rho_cool = 0.0;
  /** Graphite contribution [Δk/k]. */
  rho_graph = 0.0;
  /** Xenon contribution [Δk/k] (negative). */
  rho_xe = 0.0;
  /** Smoothed inverse period [1/s]; ±9999 s displayed as effectively infinite. */
  period_s = 9999.0;
  /** Smoothed d(ln n)/dt [1/s]. */
  dnln_rate = 0.0;

  // ---- control rods ---------------------------------------------------------
  /** Group positions, 0 = fully withdrawn, 1 = fully inserted. */
  rod_x: number[] = [1.0, 1.0, 1.0, 1.0];
  /** AZ-5 latch is active (all rods driving in at scram speed). */
  az_active = false;
  /** Previous AZ-5 input (edge detection). */
  last_az5 = false;
  /** Automatic regulator engaged (mirrored from controls for telemetry). */
  ar_auto = false;
  /** AR fission-power setpoint (mirrored from controls for telemetry). */
  ar_setpoint_rel = 0.0;
  /** Automatic regulator integral term. */
  ar_integral = 0.0;
  /** BRU-K pressure controller integral term. */
  bruk_integral = 0.0;
  /** Feedwater level controller integral term. */
  fw_integral = 0.0;
  /** Operational reactivity margin [rod-equivalents, inserted-worth basis]. */
  orm = 211.0;

  // ---- core thermal ----------------------------------------------------------
  /** Fuel (lumped pellet+clad) temperature [K]. */
  t_fuel = 293.0;
  /** Graphite stack temperature [K]. */
  t_graph = 293.0;
  /** Channel-node coolant enthalpies [J/kg] (4 axial nodes, inlet→outlet). */
  h_node: number[] = [8.4e4, 8.4e4, 8.4e4, 8.4e4];
  /** Channel-node coolant temperatures [K]. */
  t_node: number[] = [293.0, 293.0, 293.0, 293.0];
  /** Channel-node exit qualities [kg/kg]. */
  x_node: number[] = [0.0, 0.0, 0.0, 0.0];
  /** Channel-node void fractions. */
  a_node: number[] = [0.0, 0.0, 0.0, 0.0];
  /** Neutron-importance-weighted core void fraction. */
  void_core = 0.0;
  /** Core exit quality. */
  x_exit = 0.0;
  /** Mean coolant temperature [K]. */
  t_cool_avg = 293.0;
  /** Feedwater/return mixing temperature at core inlet [K]. */
  t_in = 293.0;
  /** Fuel→coolant heat flow [W] (last sub-step). */
  q_fuel_cool = 0.0;
  /** Graphite→coolant heat flow [W] (last sub-step). */
  q_graph_cool = 0.0;

  // ---- primary circuit ---------------------------------------------------------
  /** Steam-drum pressure [Pa]. */
  p_drum = 0.105e6;
  /** Steam-drum water level [m]. */
  l_drum = 1.2;
  /** Steam-drum water enthalpy [J/kg] (the downcomer supplies this). */
  h_dw = 8.4e4;
  /** Main safety valves open (hysteresis latch). */
  relief_open = false;
  /** Total core coolant flow [kg/s]. */
  flow = 0.0;
  /** Normalized pump speeds (0..1). */
  mcp_n: number[] = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];

  // ---- steam & water flows [kg/s] ------------------------------------------------
  /** Steam production at core exit. */
  g_steam_prod = 0.0;
  /** Steam to turbines. */
  g_turbine = 0.0;
  /** Steam through BRU-K bypass. */
  g_bypass = 0.0;
  /** Steam through safety valves. */
  g_relief = 0.0;
  /** Leak flow (only after fuel damage). */
  g_leak = 0.0;
  /** Feedwater into drums. */
  g_fw = 0.0;
  /** Condensate into deaerator. */
  g_cond = 0.0;

  // ---- secondary circuit ------------------------------------------------------------
  /** Feed pump speeds (0..1). */
  feed_n: number[] = [0.0, 0.0, 0.0, 0.0];
  /** Deaerator level [m]. */
  l_deaer = 1.0;
  /** Deaerator pressure [Pa]. */
  p_deaer = 0.105e6;
  /** Feedwater temperature [K]. */
  t_fw = 319.0;

  // ---- turbogenerators ------------------------------------------------------------------
  /** Shaft speeds [rad/s]. */
  omega: number[] = [0.0, 0.0];
  /** Player stop-valve switches. */
  tsv_open: boolean[] = [false, false];
  /** Breaker states (true = synchronised to grid). */
  breaker: boolean[] = [false, false];
  /** Turbine trip latches. */
  trip: boolean[] = [false, false];
  /** Condenser vacuum (0..1). */
  vacuum = 0.0;
  /** Mechanical shaft power [W]. */
  p_mech: number[] = [0.0, 0.0];
  /** Electrical output [W] (zero unless breaker closed). */
  p_elec: number[] = [0.0, 0.0];
  /** Remaining sync-failure annunciation time [s]. */
  sync_fail_t = 0.0;

  // ---- plant flags -------------------------------------------------------------------------
  /** Fuel damage latched (melt threshold exceeded): degraded cooling + leak. */
  fuel_damage = false;
  /** Current annunciator bit-set. */
  alarms = 0;

  /** Neutral, all-zero state (constructors in `reactor` layer it further). */
  static new(): ReactorState {
    return new ReactorState();
  }
}

/** Annunciator bits. `alarms` is an instantaneous evaluation each sub-step. */
export namespace alm {
  export const AZ_ACTIVE = 1 << 0;
  export const FUEL_DAMAGE = 1 << 1;
  export const PERIOD_SHORT = 1 << 2;
  export const POWER_HIGH = 1 << 3;
  export const ORM_LOW = 1 << 4;
  export const ORM_CRITICAL = 1 << 5;
  export const DRUM_LVL_LO = 1 << 6;
  export const DRUM_LVL_HI = 1 << 7;
  export const DRUM_LVL_CRIT = 1 << 8;
  export const DRUM_P_HI = 1 << 9;
  export const DRUM_P_LO = 1 << 10;
  export const CORE_FLOW_LO = 1 << 11;
  export const FW_MISMATCH = 1 << 12;
  export const DEAERATOR_LO = 1 << 13;
  export const VACUUM_LO = 1 << 14;
  export const TURB_TRIP = 1 << 15;
  export const OVERSPEED = 1 << 16;
  export const SYNC_FAIL = 1 << 17;
  export const VOID_HI = 1 << 18;
  export const FUEL_TEMP_HI = 1 << 19;
  export const GRAPHITE_HI = 1 << 20;
  export const RELIEF_OPEN = 1 << 21;
  /** Aggregate of immediately-dangerous conditions (HUD turns red). */
  export const PLANT_CRITICAL = 1 << 22;
}

/** Human-readable annunciator text for the HUD ticker. */
export function alarm_name(bit: number): string | null {
  switch (bit) {
    case alm.AZ_ACTIVE:
      return "AZ-5 EMERGENCY PROTECTION ACTUATED";
    case alm.FUEL_DAMAGE:
      return "FUEL ASSEMBLY DAMAGE — CHANNEL INTEGRITY LOST";
    case alm.PERIOD_SHORT:
      return "REACTOR PERIOD SHORT";
    case alm.POWER_HIGH:
      return "REACTOR POWER HIGH";
    case alm.ORM_LOW:
      return "OPERATIONAL REACTIVITY MARGIN LOW";
    case alm.ORM_CRITICAL:
      return "OPERATIONAL REACTIVITY MARGIN CRITICAL";
    case alm.DRUM_LVL_LO:
      return "SEPARATOR DRUM LEVEL LOW";
    case alm.DRUM_LVL_HI:
      return "SEPARATOR DRUM LEVEL HIGH";
    case alm.DRUM_LVL_CRIT:
      return "SEPARATOR DRUM LEVEL CRITICAL";
    case alm.DRUM_P_HI:
      return "SEPARATOR DRUM PRESSURE HIGH";
    case alm.DRUM_P_LO:
      return "SEPARATOR DRUM PRESSURE LOW";
    case alm.CORE_FLOW_LO:
      return "PRIMARY CIRCUIT FLOW LOW";
    case alm.FW_MISMATCH:
      return "FEEDWATER FLOW MISMATCH";
    case alm.DEAERATOR_LO:
      return "DEAERATOR LEVEL LOW";
    case alm.VACUUM_LO:
      return "CONDENSER VACUUM LOW";
    case alm.TURB_TRIP:
      return "TURBINE GENERATOR TRIP";
    case alm.OVERSPEED:
      return "TURBINE OVERSPEED";
    case alm.SYNC_FAIL:
      return "SYNCHRONISER: SPEED MISMATCH";
    case alm.VOID_HI:
      return "CORE VOID FRACTION HIGH";
    case alm.FUEL_TEMP_HI:
      return "FUEL TEMPERATURE HIGH";
    case alm.GRAPHITE_HI:
      return "GRAPHITE STACK TEMPERATURE HIGH";
    case alm.RELIEF_OPEN:
      return "MAIN SAFETY VALVES OPEN";
    case alm.PLANT_CRITICAL:
      return "*** PLANT IN CRITICAL CONDITION ***";
    default:
      return null;
  }
}

/** Plant status flag bits (HUD-side, mirrors latched booleans). */
export namespace flags {
  export const FUEL_DAMAGE = 1;
  export const AZ_ACTIVE = 2;
  export const RELIEF_OPEN = 4;
}

/** TG status bit-pack: bits 0..2 = TSV1/breaker1/trip1, bits 3..5 = TG2. */
export namespace tg {
  export const TSV1 = 1 << 0;
  export const BRK1 = 1 << 1;
  export const TRIP1 = 1 << 2;
  export const TSV2 = 1 << 3;
  export const BRK2 = 1 << 4;
  export const TRIP2 = 1 << 5;
}

/** Fixed-layout telemetry snapshot (f32/u32 only, no padding). */
export class Telemetry {
  t = 0;
  n_rel = 0;
  p_fission_mw = 0;
  p_decay_mw = 0;
  p_thermal_mw = 0;
  p_electric_mw = 0;
  mwe_tg1 = 0;
  mwe_tg2 = 0;
  rpm_tg1 = 0;
  rpm_tg2 = 0;
  period_s = 0;
  reactivity_pcm = 0;
  rho_rod_pcm = 0;
  rho_doppler_pcm = 0;
  rho_void_pcm = 0;
  rho_coolant_pcm = 0;
  rho_graphite_pcm = 0;
  rho_xenon_pcm = 0;
  void_frac = 0;
  exit_quality = 0;
  core_flow_kgs = 0;
  inlet_temp_c = 0;
  coolant_temp_c = 0;
  fuel_temp_c = 0;
  graphite_temp_c = 0;
  drum_press_mpa = 0;
  drum_level_m = 0;
  steam_prod_kgs = 0;
  steam_out_kgs = 0;
  bypass_kgs = 0;
  relief_kgs = 0;
  feedwater_kgs = 0;
  feedwater_temp_c = 0;
  deaerator_level_pct = 0;
  deaerator_press_mpa = 0;
  condensate_kgs = 0;
  mcp_speed_avg = 0;
  orm_rods = 0;
  rod_rr = 0;
  rod_ar = 0;
  rod_az = 0;
  rod_usp = 0;
  ar_setpoint_rel = 0;
  vacuum_pct = 0;
  mcp_mask = 0;
  feed_pump_mask = 0;
  tg_state = 0;
  alarms = 0;
  flags = 0;
  ar_auto = 0;

  /** Total size in bytes (45 × f32 + 5 × u32 = 50 words). */
  static readonly SIZE = 50 * 4;

  /** Byte view of the snapshot (little-endian, no copy source needed). */
  as_bytes(): Uint8Array {
    const buf = new ArrayBuffer(Telemetry.SIZE);
    const dv = new DataView(buf);
    let off = 0;
    const f32 = (v: number): void => {
      dv.setFloat32(off, v, true);
      off += 4;
    };
    const u32 = (v: number): void => {
      dv.setUint32(off, v, true);
      off += 4;
    };
    // 45 × f32
    f32(this.t);
    f32(this.n_rel);
    f32(this.p_fission_mw);
    f32(this.p_decay_mw);
    f32(this.p_thermal_mw);
    f32(this.p_electric_mw);
    f32(this.mwe_tg1);
    f32(this.mwe_tg2);
    f32(this.rpm_tg1);
    f32(this.rpm_tg2);
    f32(this.period_s);
    f32(this.reactivity_pcm);
    f32(this.rho_rod_pcm);
    f32(this.rho_doppler_pcm);
    f32(this.rho_void_pcm);
    f32(this.rho_coolant_pcm);
    f32(this.rho_graphite_pcm);
    f32(this.rho_xenon_pcm);
    f32(this.void_frac);
    f32(this.exit_quality);
    f32(this.core_flow_kgs);
    f32(this.inlet_temp_c);
    f32(this.coolant_temp_c);
    f32(this.fuel_temp_c);
    f32(this.graphite_temp_c);
    f32(this.drum_press_mpa);
    f32(this.drum_level_m);
    f32(this.steam_prod_kgs);
    f32(this.steam_out_kgs);
    f32(this.bypass_kgs);
    f32(this.relief_kgs);
    f32(this.feedwater_kgs);
    f32(this.feedwater_temp_c);
    f32(this.deaerator_level_pct);
    f32(this.deaerator_press_mpa);
    f32(this.condensate_kgs);
    f32(this.mcp_speed_avg);
    f32(this.orm_rods);
    f32(this.rod_rr);
    f32(this.rod_ar);
    f32(this.rod_az);
    f32(this.rod_usp);
    f32(this.ar_setpoint_rel);
    f32(this.vacuum_pct);
    // 5 × u32
    u32(this.mcp_mask);
    u32(this.feed_pump_mask);
    u32(this.tg_state);
    u32(this.alarms);
    u32(this.flags);
    u32(this.ar_auto);
    return new Uint8Array(buf);
  }
}
