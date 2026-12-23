import "@testing-library/jest-dom/vitest";

import { act, render } from "@testing-library/react";
import { describe, it, expect } from "vitest";

import { SimulationProvider, useSimulation } from "./SimulationContext";
import type { SimulationContextValue } from "./SimulationContext";

function mountProbe(): { current: () => SimulationContextValue } {
  let captured: SimulationContextValue | undefined;
  function Probe() {
    captured = useSimulation();
    return null;
  }
  render(
    <SimulationProvider>
      <Probe />
    </SimulationProvider>,
  );
  return { current: () => captured as SimulationContextValue };
}

describe("SimulationProvider", () => {
  it("renders SimulationProvider and useSimulation returns an object", () => {
    const probe = mountProbe();
    expect(probe.current()).toBeDefined();
    expect(typeof probe.current()).toBe("object");
    expect(probe.current()).not.toBeNull();
  });

  it("applies scenario presets with matching plant state and controls", () => {
    const probe = mountProbe();

    act(() => {
      probe.current().setScenario("nominal-100");
    });
    expect(probe.current().scenario).toBe("nominal-100");
    const nominal = probe.current().reactor.tele();
    expect(nominal.p_thermal_mw).toBeGreaterThan(2500);
    expect(nominal.mcp_mask).not.toBe(0);
    expect(probe.current().controls.mcp_run[0]).toBe(true);
    expect(probe.current().controls.breaker_close[0]).toBe(true);

    act(() => {
      probe.current().setScenario("turbine-trip");
    });
    expect(probe.current().scenario).toBe("turbine-trip");
    expect(probe.current().controls.tsv_open).toEqual([false, false]);
    // Breakers are open and trips are latched on both turbogenerators.
    const tripState = probe.current().reactor.tele().tg_state;
    expect(tripState & 0b100100).toBe(0b100100);
    expect(tripState & 0b010010).toBe(0);

    act(() => {
      probe.current().setScenario("cold-shutdown");
    });
    expect(probe.current().scenario).toBe("cold-shutdown");
    expect(probe.current().controls.mcp_run.every((v) => v === false)).toBe(true);
    expect(probe.current().controls.tsv_open).toEqual([false, false]);
    expect(probe.current().reactor.tele().p_thermal_mw).toBeLessThan(1);
  });
});
