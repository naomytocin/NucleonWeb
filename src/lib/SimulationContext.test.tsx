import "@testing-library/jest-dom/vitest";

import { render } from "@testing-library/react";
import { describe, it, expect } from "vitest";

import { SimulationProvider, useSimulation } from "./SimulationContext";
import type { SimulationContextValue } from "./SimulationContext";

describe("SimulationProvider", () => {
  it("renders SimulationProvider and useSimulation returns an object", () => {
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

    expect(captured).toBeDefined();
    expect(typeof captured).toBe("object");
    expect(captured).not.toBeNull();
  });
});
