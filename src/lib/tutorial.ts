import { flags, type ControlInputs, type Telemetry } from '@/sim/state';

/**
 * Guided cold-start tutorial for the RBMK-1000 control room.
 *
 * Every step is action-based: the learner performs the action on the real
 * console controls and the step completes when the plant state shows it.
 * `selectors` are spotlight keys consumed by the CSS rules in index.css
 * (`[data-tutorial-active~='<key>'] [data-tutorial~='<key>']`).
 */

export interface TutorialProbe {
  /** Current value of the ACK / SILENCE counter. */
  ackTick: number;
  /** ACK counter value when the current step started. */
  ackBase: number;
  /** Current simulation time scale (0 = paused). */
  timeScale: number;
  /** Time scale value when the current step started. */
  speedBase: number;
}

export interface TutorialStep {
  id: string;
  step: number;
  /** Main instruction shown in the tutorial bar. */
  instruction: string;
  /** Short explanation of why the step matters. */
  hint: string;
  /** Target badge shown next to the step counter. */
  target: string;
  /** Spotlight keys for controls that should pulse on screen. */
  selectors: readonly string[];
  /** Station deck tab that contains the target controls. */
  tab: 'SIUR' | 'COOLANT' | 'SIUT';
  /** True once the learner has performed the step's action. */
  check: (t: Telemetry, c: ControlInputs, probe: TutorialProbe) => boolean;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'speed',
    step: 1,
    instruction: 'Use the header speed controls: press 2×, 5× or 10× to run the plant clock.',
    hint: 'A faster clock speeds up the simulation. You can pause again at any time.',
    target: 'Header · Speed',
    selectors: ['speed'],
    tab: 'SIUR',
    check: (_t, _c, p) => p.timeScale >= 2 && p.timeScale !== p.speedBase,
  },
  {
    id: 'ack',
    step: 2,
    instruction: 'Press ACK / SILENCE in the header to acknowledge the annunciators.',
    hint: 'New alarms flash until you acknowledge them. ACK / SILENCE also stops the klaxon.',
    target: 'Header · ACK',
    selectors: ['ack-silence'],
    tab: 'SIUR',
    check: (_t, _c, p) => p.ackTick > p.ackBase,
  },
  {
    id: 'az5',
    step: 3,
    instruction: 'Press the AZ-5 SCRAM button in SIUR to trip the reactor.',
    hint: 'AZ-5 drives every control rod into the core and latches the trip.',
    target: 'SIUR · AZ-5',
    selectors: ['az5'],
    tab: 'SIUR',
    check: (t) => (t.flags & flags.AZ_ACTIVE) !== 0,
  },
  {
    id: 'az-reset-ar',
    step: 4,
    instruction: 'Press Reset AZ-5, then switch AR AUTO on.',
    hint: 'Reset clears the trip latch. AR AUTO lets the regulator hold reactivity for you.',
    target: 'SIUR · Reset + AR AUTO',
    selectors: ['az-reset', 'ar-auto'],
    tab: 'SIUR',
    check: (t, c) => (t.flags & flags.AZ_ACTIVE) === 0 && c.ar_auto,
  },
  {
    id: 'mcp',
    step: 5,
    instruction: 'On COOLANT, start MCP 1, 2, 3 and 4 to establish core flow.',
    hint: 'Four running main circulation pumps move enough water to carry heat out of the core.',
    target: 'COOLANT · MCP 1–4',
    selectors: ['mcp'],
    tab: 'COOLANT',
    check: (_t, c) => c.mcp_run[0] && c.mcp_run[1] && c.mcp_run[2] && c.mcp_run[3],
  },
  {
    id: 'feedwater',
    step: 6,
    instruction: 'Start FW 1 and FW 2 to feed the steam drums.',
    hint: 'The feedwater pumps keep the drum level under control as steam leaves the drums.',
    target: 'COOLANT · FW 1–2',
    selectors: ['fw'],
    tab: 'COOLANT',
    check: (_t, c) => c.feed_pump_run[0] && c.feed_pump_run[1],
  },
  {
    id: 'bruk-auto',
    step: 7,
    instruction: 'Switch BRU-K AUTO on for automatic drum pressure control.',
    hint: 'BRU-K AUTO dumps excess steam to the condenser and holds drum pressure steady.',
    target: 'COOLANT · BRU-K AUTO',
    selectors: ['bruk-auto'],
    tab: 'COOLANT',
    check: (_t, c) => c.bruk_auto,
  },
  {
    id: 'aux',
    step: 8,
    instruction: 'Start the Condensate and Circ water pumps in the Auxiliary group.',
    hint: 'These pumps cool the condenser so the turbine can keep vacuum and spin up cleanly.',
    target: 'COOLANT · Auxiliary',
    selectors: ['aux'],
    tab: 'COOLANT',
    check: (_t, c) => c.condensate_pumps && c.circulating_water,
  },
  {
    id: 'tsv',
    step: 9,
    instruction: 'On SIUT, open TSV 1 and TSV 2 to admit steam to the turbogenerators.',
    hint: 'The stop valves let steam reach the turbine. Both lines must be open.',
    target: 'SIUT · TSV 1–2',
    selectors: ['tsv'],
    tab: 'SIUT',
    check: (_t, c) => c.tsv_open[0] && c.tsv_open[1],
  },
  {
    id: 'gvp',
    step: 10,
    instruction: 'Raise GVP 1 or GVP 2 above 10% to load the generator.',
    hint: 'You are at the controls. The governor valves set how much steam reaches each turbine.',
    target: 'SIUT · GVP 1–2',
    selectors: ['gvp'],
    tab: 'SIUT',
    check: (_t, c) => (c.gvp[0] ?? 0) > 0.1 || (c.gvp[1] ?? 0) > 0.1,
  },
];

export const TUTORIAL_TOTAL = TUTORIAL_STEPS.length;
