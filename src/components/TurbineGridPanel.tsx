import type { JSX } from 'react';
import StateButton from './StateButton';

/**
 * TurbineGridPanel — Station [3] SIUT / TURBINE & GRID (control-room station 3).
 *
 * STUB panel. Props: none. Renders, using StateButton:
 *  - TSV 1&2 (turbine stop valves 1 & 2)
 *  - GVP 1&2 (governor valves 1 & 2)
 *  - Turbine Reset (momentary turbine-trip reset; applied to both TGs)
 *  - Grid Breakers 1&2 (synchronised-to-grid breakers 1 & 2)
 *
 * No simulation wiring yet.
 */

/** Turbine & grid control labels (verbatim order). */
export const TURBINE_GRID_CONTROLS = [
  'TSV 1&2',
  'GVP 1&2',
  'Turbine Reset',
  'Grid Breakers 1&2',
] as const;

export default function TurbineGridPanel(): JSX.Element {
  return (
    <div
      className="w-full h-full min-h-0 min-w-0 overflow-hidden flex flex-col gap-1.5 p-2 bg-zinc-950 border border-zinc-800 rounded"
      aria-label="Turbine & Grid"
      data-panel="turbine-grid"
    >
      {/* header */}
      <div className="shrink-0 flex items-center justify-between">
        <span className="text-xs font-mono tracking-widest text-zinc-300">
          TURBINE &amp; GRID
        </span>
        <span className="text-[10px] font-mono text-zinc-500">SIUT</span>
      </div>

      {/* controls */}
      <div className="flex-1 min-h-0 grid grid-cols-1 gap-1.5 content-start">
        {/* TSV 1&2 — turbine stop valves */}
        <div className="flex flex-col gap-1.5 min-h-0">
          <span className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">
            TSV 1&amp;2
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            <StateButton label="TSV 1" state="off" />
            <StateButton label="TSV 2" state="off" />
          </div>
        </div>

        {/* GVP 1&2 — governor valves */}
        <div className="flex flex-col gap-1.5 min-h-0">
          <span className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">
            GVP 1&amp;2
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            <StateButton label="GVP 1" state="off" />
            <StateButton label="GVP 2" state="off" />
          </div>
        </div>

        {/* Turbine Reset */}
        <StateButton label="Turbine Reset" state="off" />

        {/* Grid Breakers 1&2 */}
        <div className="flex flex-col gap-1.5 min-h-0">
          <span className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">
            Grid Breakers 1&amp;2
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            <StateButton label="Grid Breaker 1" state="off" />
            <StateButton label="Grid Breaker 2" state="off" />
          </div>
        </div>
      </div>
    </div>
  );
}
