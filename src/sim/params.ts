//! Calibrated RBMK-1000 plant parameters.
//!
//! Every constant of the physics model lives here, SI units throughout.
//! `RBMKParams.standard()` is the playable, "retrofitted" plant;
//! `RBMKParams.legacy_1986()` is the meaner pre-accident configuration
//! (lower β_eff, stronger positive void coefficient, longer generation time).

/** Classic U-235 thermal 6-group data, rescaled to β_eff. */
const BETA_REL: readonly number[] = [0.0331, 0.219, 0.196, 0.395, 0.1151, 0.042];

/** Complete parameter set for one plant simulation. */
export class RBMKParams {
  // ---- thermal rating ---------------------------------------------------
  /** Nominal fission+decay thermal power [W]. (RBMK-1000: 3200 MWt.) */
  p_nominal_w: number;
  /** Nominal gross electric output of both turbogenerators [W]. */
  p_electric_nominal_w: number;

  // ---- point kinetics ---------------------------------------------------
  /** Prompt neutron generation time Λ [s] (graphite core: ~1 ms). */
  gen_time: number;
  /** Total effective delayed neutron fraction β_eff. */
  beta_eff: number;
  /** Delayed neutron fractions per group (Σ = `beta_eff`). */
  beta_i: number[];
  /** Delayed precursor decay constants λ_i [1/s]. */
  lambda_i: number[];
  /** Intrinsic neutron source strength [normalized n/s] (start-up sources). */
  source_n: number;
  /** Hard cap on normalized fission power (numerical + gameplay guard). */
  n_cap: number;

  // ---- reactivity budget ------------------------------------------------
  /** Built-in core excess reactivity with all rods fully withdrawn [Δk/k]. */
  rho_excess: number;
  /** Fuel temperature (Doppler) coefficient [Δk/k per K], linear form. */
  alpha_doppler: number;
  /** Doppler reference fuel temperature [K]. */
  t_ref_fuel: number;
  /** Steam void coefficient [Δk/k per unit void fraction] — **positive**. */
  alpha_void: number;
  /** Pressure-scaling exponent for the void worth. */
  void_press_exp: number;
  /** Floor of the void-worth pressure scaling factor. */
  void_press_floor: number;
  /** Void-coefficient power gain: multiplier at zero power. */
  void_gain_hi: number;
  /** Void-coefficient power gain: multiplier at ≥100 % power. */
  void_gain_lo: number;
  /** Graphite stack temperature coefficient [Δk/k per K] (slow, positive). */
  alpha_graphite: number;
  /** Graphite reference temperature [K]. */
  t_ref_graphite: number;
  /** Subcooled coolant temperature coefficient [Δk/k per K] (positive). */
  alpha_coolant: number;
  /** Coolant reference temperature [K] (cold refuelling floor). */
  t_ref_coolant: number;

  // ---- xenon-135 / iodine-135 -------------------------------------------
  /** I-135 decay constant [1/s] (t½ = 6.57 h). */
  lambda_i135: number;
  /** Xe-135 decay constant [1/s] (t½ = 9.17 h). */
  lambda_xe135: number;
  /** Direct Xe-135 fission yield relative to I-135 yield (γ_X/γ_I). */
  xe_direct_yield: number;
  /** Neutron burnout rate of Xe-135 at 100 % flux, σφ₀ [1/s]. */
  xe_burnout_rate: number;
  /** Equilibrium xenon reactivity worth at 100 % power [Δk/k]. */
  w_xenon: number;

  // ---- decay heat ---------------------------------------------------------
  /** Decay-heat group fractions of steady fission power (Σ ≈ 0.065). */
  decay_frac: number[];
  /** Decay-heat group time constants [s]. */
  decay_tau: number[];

  // ---- control rods -------------------------------------------------------
  /** Inserted-worth scale per group [Δk/k]: [RR, AR, AZ, USP]. */
  rod_worth: number[];
  /** Graphite-displacer tip-bump amplitude per group [Δk/k] (positive scram). */
  rod_tip_amp: number[];
  /** Normal drive speed per group [fraction of core height per second]. */
  rod_speed: number[];
  /** AZ-5 scram insertion speed [fraction/s]. */
  rod_speed_scram: number;
  /** Length of the bottom water gap displaced by the graphite tip. */
  rod_tip_zone: number;
  /** Automatic regulator (AR) proportional gain on log-power error. */
  ar_kp: number;
  /** AR integral gain [1/s]. */
  ar_ki: number;
  /** AR drive speed [fraction/s] in automatic mode. */
  ar_speed: number;
  /** AR deadband on log-power error. */
  ar_deadband: number;

  // ---- fuel & graphite thermals -------------------------------------------
  /** Fuel node heat capacity [J/K]. */
  c_fuel: number;
  /** Graphite stack heat capacity [J/K]. */
  c_graphite: number;
  /** Fuel→coolant conductance at nominal flow, zero void [W/K]. */
  g_fuel_0: number;
  /** Conductance loss per unit void fraction (boiling deterioration). */
  g_fuel_void_loss: number;
  /** Conductance multiplier floor at full void. */
  g_fuel_void_floor: number;
  /** Conductance gain from forced flow: `0.25 + g·(ṁ/ṁ_nom)`. */
  g_fuel_flow_gain: number;
  /** Conductance multiplier floor at zero flow. */
  g_fuel_flow_floor: number;
  /** Conductance multiplier ceiling. */
  g_fuel_flow_ceiling: number;
  /** Fuel→graphite gap conductance [W/K]. */
  g_gap: number;
  /** Graphite→coolant conductance [W/K]. */
  g_graphite: number;
  /** Fuel temperature above which fuel damage is latched [K]. */
  t_fuel_damage: number;
  /** Fraction of fission energy deposited in the fuel (rest in graphite). */
  fuel_share: number;
  /** Fraction of decay heat deposited in the fuel. */
  decay_to_fuel: number;

  // ---- coolant channels (1D, 4 axial nodes) -------------------------------
  /** Nominal core coolant mass flow [kg/s]. */
  m_flow_nom: number;
  /** Total coolant mass inside the core [kg]. */
  m_water_core: number;
  /** Per-node coolant mass floor as void collapses inventory [kg]. */
  node_mass_floor: number;
  /** Node mass loss per unit node void fraction. */
  node_void_mass_frac: number;
  /** Water specific heat at 300 K [J/(kg·K)]. */
  cp_water_base: number;
  /** Water specific heat slope [J/(kg·K²)]. */
  cp_water_slope: number;
  /** Axial heat-deposition shape (Σ = 1). */
  heat_shape: number[];
  /** Axial neutron-importance weights for core-average void (Σ = 1). */
  void_weight: number[];
  /** Pump-curve flow exponent. */
  flow_exp: number;
  /** Natural-circulation fraction of nominal flow (fully developed). */
  nat_circ_frac: number;
  /** Graphite temperature rise over which natural circulation develops [K]. */
  nat_circ_span: number;
  /** Clamp on channel exit quality (dryout guard). */
  quality_max: number;

  // ---- main circulation pumps (8, 6 normally running) ---------------------
  /** Reference pump count for the flow curve. */
  mcp_ref_count: number;
  /** Pump run-up time constant [s] (large flywheel). */
  mcp_start_tau: number;
  /** Pump coast-down time constant [s]. */
  mcp_coast_tau: number;

  // ---- feedwater & deaerator ----------------------------------------------
  /** Feedwater pump capacity [kg/s] each. */
  feed_pump_cap: number;
  /** Feed pump run-up time constant [s]. */
  feed_start_tau: number;
  /** Feed pump coast-down time constant [s]. */
  feed_coast_tau: number;
  /** Drum-level controller proportional gain [1/m]. */
  fw_kp: number;
  /** Drum-level controller integral gain [1/(m·s)]. */
  fw_ki: number;
  /** Drum-level controller steam-flow feedforward fraction. */
  fw_ff: number;
  /** Deaerator nominal pressure [Pa]. */
  deaer_p_nom: number;
  /** Deaerator nominal level [m]. */
  deaer_level_nom: number;
  /** Deaerator pressure relaxation time constant [s]. */
  deaer_tau: number;
  /** Deaerator storage area [m²]. */
  deaer_area: number;
  /** Condensate pump capacity [kg/s]. */
  condensate_cap: number;
  /** Automatic make-up flow when the deaerator is low [kg/s]. */
  makeup_cap: number;
  /** Deaerator level below which make-up starts [m]. */
  makeup_level: number;
  /** Feed pumps lose suction below this deaerator level [m]. */
  feed_npsh_level: number;

  // ---- steam drums (4, lumped) ---------------------------------------------
  /** Nominal drum pressure [Pa]. */
  p_drum_nom: number;
  /** Drum water inventory (energy node) [kg]. */
  m_drum_water: number;
  /** Drum + secondary energy capacitance [J/Pa]. */
  drum_energy_cap: number;
  /** Drum water-surface area (level response) [m²]. */
  drum_area: number;
  /** Shrink/swell coefficient [m/Pa]. */
  swell_coeff: number;
  /** Main safety-valve opening pressure [Pa]. */
  relief_p_open: number;
  /** Main safety-valve reseating pressure [Pa]. */
  relief_p_close: number;
  /** Safety-valve combined capacity at nominal pressure [kg/s]. */
  relief_cap: number;
  /** Nominal drum water level [m]. */
  level_nom: number;
  /** Drum level range (0..`level_max`) [m]. */
  level_max: number;

  // ---- turbogenerators (2 × 500 MW) ----------------------------------------
  /** Steam capacity of one TG at nominal pressure, wide-open valve [kg/s]. */
  tg_steam_cap: number;
  /** Effective specific work extracted per kg of steam [J/kg] at nominal P. */
  tg_work_jkg: number;
  /** Shaft inertia of one TG line [kg·m²]. */
  tg_inertia: number;
  /** Grid synchronous speed [rad/s]. */
  tg_omega0: number;
  /** Generator efficiency. */
  tg_gen_eff: number;
  /** Shaft friction/windage loss at synchronous speed [W]. */
  tg_fric_w: number;
  /** Overspeed trip threshold (fraction of ω₀). */
  tg_overspeed: number;
  /** Synchronisation speed window (fraction of ω₀). */
  tg_sync_window: number;
  /** BRU-K bypass-to-condenser capacity at nominal pressure [kg/s]. */
  bruk_cap: number;
  /** BRU-K automatic pressure controller proportional gain [1/Pa]. */
  bruk_kp: number;
  /** BRU-K automatic pressure controller integral gain [1/(Pa·s)]. */
  bruk_ki: number;
  /** Condenser vacuum pull-down time constant [s]. */
  vacuum_tau: number;
  /** Turbine efficiency multiplier floor at zero vacuum. */
  vac_eff_floor: number;

  // ---- automatic protections ----------------------------------------------
  /** Drum level below which AZ-5 trips [m]. */
  trip_level_low: number;
  /** Core flow fraction below which AZ-5 trips… */
  trip_flow_frac: number;
  /** …when fission power exceeds this fraction. */
  trip_flow_power: number;
  /** Fission power above which loss of both TGs trips AZ-5. */
  trip_both_tg_power: number;

  // ---- annunciator thresholds ---------------------------------------------
  /** Reactor period [s] below which the short-period alarm sounds. */
  alm_period: number;
  /** Fission power fraction for the high-power alarm. */
  alm_power_high: number;
  /** ORM below which the margin alarm sounds [rod-equivalents]. */
  alm_orm_low: number;
  /** ORM below which the critical-margin alarm sounds [rod-equivalents]. */
  alm_orm_crit: number;
  /** Drum level low alarm [m]. */
  alm_level_lo: number;
  /** Drum level critical-low alarm [m]. */
  alm_level_lo_crit: number;
  /** Drum level high alarm [m]. */
  alm_level_hi: number;
  /** Drum level critical-high alarm [m]. */
  alm_level_hi_crit: number;
  /** Drum pressure high alarm [Pa]. */
  alm_p_hi: number;
  /** Drum pressure low alarm (only when the core is hot) [Pa]. */
  alm_p_lo_hot: number;
  /** "Hot core" graphite temperature for pressure-low gating [K]. */
  alm_hot_t: number;
  /** Core flow low alarm [kg/s]. */
  alm_flow_lo: number;
  /** Core void high alarm (fraction). */
  alm_void_hi: number;
  /** Fission power fraction gating the void alarm. */
  alm_void_power: number;
  /** Fuel temperature high alarm [K]. */
  alm_fuel_hi: number;
  /** Graphite temperature high alarm [K]. */
  alm_graph_hi: number;
  /** Condenser vacuum low alarm (fraction), only when a TG is synced. */
  alm_vac_lo: number;

  constructor() {
    const beta_eff = 6.5e-3;

    // ---- thermal rating ----
    this.p_nominal_w = 3.2e9;
    this.p_electric_nominal_w = 1.0e9;

    // ---- point kinetics ----
    this.gen_time = 1.0e-3;
    this.beta_eff = beta_eff;
    this.beta_i = BETA_REL.map((r) => beta_eff * r);
    this.lambda_i = [0.0124, 0.0305, 0.111, 0.301, 1.14, 3.01];
    this.source_n = 1.0e-6;
    this.n_cap = 5.0;

    // ---- reactivity budget ----
    this.rho_excess = 4.5e-2;
    this.alpha_doppler = -1.6e-5;
    this.t_ref_fuel = 950.0;
    this.alpha_void = 2.2e-2;
    this.void_press_exp = 0.35;
    this.void_press_floor = 0.3;
    this.void_gain_hi = 1.7;
    this.void_gain_lo = 1.0;
    this.alpha_graphite = 3.0e-6;
    this.t_ref_graphite = 773.0;
    this.alpha_coolant = 4.0e-5;
    this.t_ref_coolant = 293.0;

    // ---- xenon-135 / iodine-135 ----
    this.lambda_i135 = 2.87e-5;
    this.lambda_xe135 = 2.09e-5;
    this.xe_direct_yield = 0.0371;
    this.xe_burnout_rate = 1.06e-4;
    this.w_xenon = 0.1066;

    // ---- decay heat ----
    this.decay_frac = [0.015, 0.025, 0.025];
    this.decay_tau = [5.0, 100.0, 5000.0];

    // ---- control rods ----
    this.rod_worth = [0.058, 0.008, 0.022, 0.012];
    this.rod_tip_amp = [9.0e-4, 1.2e-4, 6.0e-4, 1.8e-4];
    this.rod_speed = [0.03, 0.0286, 0.0, 0.03];
    this.rod_speed_scram = 0.0557;
    this.rod_tip_zone = 0.18;
    this.ar_kp = 4.0;
    this.ar_ki = 0.12;
    this.ar_speed = 0.05;
    this.ar_deadband = 0.003;

    // ---- fuel & graphite thermals ----
    this.c_fuel = 5.8e7;
    this.c_graphite = 1.2e9;
    this.g_fuel_0 = 5.5e6;
    this.g_fuel_void_loss = 0.5;
    this.g_fuel_void_floor = 0.3;
    this.g_fuel_flow_gain = 0.75;
    this.g_fuel_flow_floor = 0.3;
    this.g_fuel_flow_ceiling = 1.1;
    this.g_gap = 3.0e5;
    this.g_graphite = 5.2e5;
    this.t_fuel_damage = 3073.0;
    this.fuel_share = 0.945;
    this.decay_to_fuel = 0.95;

    // ---- coolant channels ----
    this.m_flow_nom = 10000.0;
    this.m_water_core = 43000.0;
    this.node_mass_floor = 2000.0;
    this.node_void_mass_frac = 0.55;
    this.cp_water_base = 4300.0;
    this.cp_water_slope = 2.6;
    this.heat_shape = [0.16, 0.27, 0.3, 0.27];
    this.void_weight = [0.14, 0.26, 0.3, 0.3];
    this.flow_exp = 0.85;
    this.nat_circ_frac = 0.045;
    this.nat_circ_span = 400.0;
    this.quality_max = 0.95;

    // ---- main circulation pumps ----
    this.mcp_ref_count = 6.0;
    this.mcp_start_tau = 9.0;
    this.mcp_coast_tau = 16.0;

    // ---- feedwater & deaerator ----
    this.feed_pump_cap = 480.0;
    this.feed_start_tau = 6.0;
    this.feed_coast_tau = 10.0;
    this.fw_kp = 2.0;
    this.fw_ki = 1.0;
    this.fw_ff = 1.0;
    this.deaer_p_nom = 0.69e6;
    this.deaer_level_nom = 1.0;
    this.deaer_tau = 60.0;
    this.deaer_area = 80.0;
    this.condensate_cap = 1700.0;
    this.makeup_cap = 250.0;
    this.makeup_level = 0.45;
    this.feed_npsh_level = 0.25;

    // ---- steam drums ----
    this.p_drum_nom = 6.9e6;
    this.m_drum_water = 3.0e5;
    this.drum_energy_cap = 2.4e4;
    this.drum_area = 190.0;
    this.swell_coeff = 0.8e-6;
    this.relief_p_open = 7.35e6;
    this.relief_p_close = 7.0e6;
    this.relief_cap = 1400.0;
    this.level_nom = 1.2;
    this.level_max = 2.4;

    // ---- turbogenerators ----
    this.tg_steam_cap = 830.0;
    this.tg_work_jkg = 660.0e3;
    this.tg_inertia = 6.08e7;
    this.tg_omega0 = 314.159265;
    this.tg_gen_eff = 0.985;
    this.tg_fric_w = 3.0e6;
    this.tg_overspeed = 1.12;
    this.tg_sync_window = 0.004;
    this.bruk_cap = 950.0;
    this.bruk_kp = 1.25e-5;
    this.bruk_ki = 5.0e-7;
    this.vacuum_tau = 90.0;
    this.vac_eff_floor = 0.7;

    // ---- automatic protections ----
    this.trip_level_low = 0.3;
    this.trip_flow_frac = 0.35;
    this.trip_flow_power = 0.15;
    this.trip_both_tg_power = 0.25;

    // ---- annunciator thresholds ----
    this.alm_period = 20.0;
    this.alm_power_high = 1.05;
    this.alm_orm_low = 30.0;
    this.alm_orm_crit = 15.0;
    this.alm_level_lo = 0.6;
    this.alm_level_lo_crit = 0.35;
    this.alm_level_hi = 1.9;
    this.alm_level_hi_crit = 2.15;
    this.alm_p_hi = 7.3e6;
    this.alm_p_lo_hot = 1.5e6;
    this.alm_hot_t = 550.0;
    this.alm_flow_lo = 3500.0;
    this.alm_void_hi = 0.65;
    this.alm_void_power = 0.3;
    this.alm_fuel_hi = 1773.0;
    this.alm_graph_hi = 1023.0;
    this.alm_vac_lo = 0.5;
  }

  /** Modernised, playable RBMK-1000 (retrofit-class void coefficient). */
  static standard(): RBMKParams {
    return new RBMKParams();
  }

  /** Default parameter set (identical to `standard()`). */
  static default(): RBMKParams {
    return RBMKParams.standard();
  }

  /**
   * Pre-accident (1986) configuration: lower β_eff, stronger positive void
   * coefficient, longer prompt generation time. Handle with respect.
   */
  static legacy_1986(): RBMKParams {
    const p = RBMKParams.standard();
    p.beta_eff = 4.8e-3;
    p.beta_i = BETA_REL.map((r) => p.beta_eff * r);
    p.gen_time = 1.3e-3;
    p.alpha_void = 3.0e-2;
    p.void_gain_hi = 1.9;
    p.alpha_doppler = -1.3e-5;
    return p;
  }
}
