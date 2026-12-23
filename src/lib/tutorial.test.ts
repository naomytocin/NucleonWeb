import { describe, expect, it } from 'vitest';

import { ControlInputs, flags } from '../sim/state';
import type { Telemetry } from '../sim/state';
import { TUTORIAL_STEPS, TUTORIAL_TOTAL, type TutorialProbe, type TutorialStep } from './tutorial';

const probe = (overrides: Partial<TutorialProbe> = {}): TutorialProbe => ({
  ackTick: 0,
  ackBase: 0,
  timeScale: 1,
  speedBase: 1,
  ...overrides,
});

const tele = (flagBits = 0): Telemetry => ({ flags: flagBits }) as Telemetry;

const stepById = (id: string): TutorialStep => {
  const found = TUTORIAL_STEPS.find((s) => s.id === id);
  if (!found) throw new Error(`Missing tutorial step: ${id}`);
  return found;
};

describe('tutorial steps', () => {
  it('has ten sequential steps with instructions, hints and spotlight selectors', () => {
    expect(TUTORIAL_TOTAL).toBe(10);
    expect(TUTORIAL_STEPS.map((s) => s.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(TUTORIAL_STEPS.map((s) => s.id)).size).toBe(TUTORIAL_STEPS.length);
    for (const s of TUTORIAL_STEPS) {
      expect(s.instruction.length).toBeGreaterThan(10);
      expect(s.hint.length).toBeGreaterThan(10);
      expect(s.target.length).toBeGreaterThan(2);
      expect(s.selectors.length).toBeGreaterThan(0);
      for (const sel of s.selectors) expect(sel).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('step 1 completes only after the learner changes the clock to 2× or faster', () => {
    const s = stepById('speed');
    const c = new ControlInputs();
    expect(s.check(tele(), c, probe({ timeScale: 1 }))).toBe(false);
    expect(s.check(tele(), c, probe({ timeScale: 0 }))).toBe(false);
    expect(s.check(tele(), c, probe({ timeScale: 2, speedBase: 2 }))).toBe(false);
    expect(s.check(tele(), c, probe({ timeScale: 2, speedBase: 1 }))).toBe(true);
    expect(s.check(tele(), c, probe({ timeScale: 5, speedBase: 1 }))).toBe(true);
  });

  it('step 2 completes only after a new ACK / SILENCE press', () => {
    const s = stepById('ack');
    const c = new ControlInputs();
    expect(s.check(tele(), c, probe({ ackTick: 0, ackBase: 0 }))).toBe(false);
    expect(s.check(tele(), c, probe({ ackTick: 1, ackBase: 1 }))).toBe(false);
    expect(s.check(tele(), c, probe({ ackTick: 2, ackBase: 1 }))).toBe(true);
  });

  it('AZ-5 and reset/AR steps follow the trip flag and AR AUTO switch', () => {
    const az5 = stepById('az5');
    const reset = stepById('az-reset-ar');
    const c = new ControlInputs();
    expect(az5.check(tele(0), c, probe())).toBe(false);
    expect(az5.check(tele(flags.AZ_ACTIVE), c, probe())).toBe(true);
    expect(reset.check(tele(flags.AZ_ACTIVE), c, probe())).toBe(false);
    c.ar_auto = true;
    expect(reset.check(tele(flags.AZ_ACTIVE), c, probe())).toBe(false);
    expect(reset.check(tele(0), c, probe())).toBe(true);
  });

  it('pump, feedwater, BRU-K and auxiliary steps follow their control switches', () => {
    const c = new ControlInputs();

    const mcp = stepById('mcp');
    expect(mcp.check(tele(), c, probe())).toBe(false);
    c.mcp_run = [true, true, true, false, false, false, false, false];
    expect(mcp.check(tele(), c, probe())).toBe(false);
    c.mcp_run[3] = true;
    expect(mcp.check(tele(), c, probe())).toBe(true);

    const fw = stepById('feedwater');
    c.feed_pump_run = [true, false, false, false];
    expect(fw.check(tele(), c, probe())).toBe(false);
    c.feed_pump_run[1] = true;
    expect(fw.check(tele(), c, probe())).toBe(true);

    const bruk = stepById('bruk-auto');
    expect(bruk.check(tele(), c, probe())).toBe(false);
    c.bruk_auto = true;
    expect(bruk.check(tele(), c, probe())).toBe(true);

    const aux = stepById('aux');
    expect(aux.check(tele(), c, probe())).toBe(false);
    c.condensate_pumps = true;
    expect(aux.check(tele(), c, probe())).toBe(false);
    c.circulating_water = true;
    expect(aux.check(tele(), c, probe())).toBe(true);
  });

  it('TSV and GVP steps require both stop valves and more than 10% governor opening', () => {
    const c = new ControlInputs();
    const tsv = stepById('tsv');
    expect(tsv.check(tele(), c, probe())).toBe(false);
    c.tsv_open = [true, false];
    expect(tsv.check(tele(), c, probe())).toBe(false);
    c.tsv_open = [true, true];
    expect(tsv.check(tele(), c, probe())).toBe(true);

    const gvp = stepById('gvp');
    c.gvp = [0.1, 0];
    expect(gvp.check(tele(), c, probe())).toBe(false);
    c.gvp = [0.11, 0];
    expect(gvp.check(tele(), c, probe())).toBe(true);
    c.gvp = [0, 0.5];
    expect(gvp.check(tele(), c, probe())).toBe(true);
  });
});
