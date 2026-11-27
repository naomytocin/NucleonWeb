import { useState } from 'react';
import type { Dispatch, JSX, SetStateAction } from 'react';
import StateButton from './StateButton';

/**
 * CoolantFeedwaterPanel — Station [2] COOLANT & FEEDWATER (control-room station 2).
 *
 * STUB panel. Contains:
 *  - Condensate extraction pumps switch
 *  - Condenser circulating-water pumps switch
 *  - Main Circulation Pumps MCP 1–8 switches
 *  - Feedwater pumps FW 1–4 switches
 *  - BRU-K bypass valve (steam-to-condenser bypass opening 0..100%)
 *
 * No simulation wiring yet; local component state only.
 */

export const MCP_COUNT = 8;
export const FW_COUNT = 4;

export interface CoolantFeedwaterPanelProps {
  /** Initial MCP run states (8). */
  mcpRun?: readonly boolean[];
  /** Initial FW run states (4). */
  fwRun?: readonly boolean[];
}

function range(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i);
}

export default function CoolantFeedwaterPanel({ mcpRun, fwRun }: CoolantFeedwaterPanelProps): JSX.Element {
  const [condensatePumps, setCondensatePumps] = useState(true);
  const [circulatingWater, setCirculatingWater] = useState(true);
  const [mcp, setMcp] = useState<boolean[]>(() =>
    range(MCP_COUNT).map((i) => mcpRun?.[i] ?? i < 4),
  );
  const [fw, setFw] = useState<boolean[]>(() => range(FW_COUNT).map((i) => fwRun?.[i] ?? true));
  const [brukValve, setBrukValve] = useState(0);
  const [brukAuto, setBrukAuto] = useState(true);

  const toggle = (setter: Dispatch<SetStateAction<boolean[]>>, index: number): void => {
    setter((prev) => prev.map((v, i) => (i === index ? !v : v)));
  };

  return (
    <section
      className="w-full h-full min-h-0 min-w-0 overflow-hidden flex flex-col gap-1.5 p-2 bg-zinc-950 border border-zinc-800 rounded"
      aria-label="Coolant & Feedwater"
      data-panel="coolant-feedwater"
    >
      <header className="shrink-0 flex items-center justify-between">
        <h2 className="text-xs font-mono tracking-widest text-zinc-300">COOLANT &amp; FEEDWATER</h2>
        <span className="text-[10px] font-mono text-zinc-500">STATION 2</span>
      </header>

      <div className="flex-1 min-h-0 grid grid-cols-12 gap-1.5">
        {/* Auxiliary pumps */}
        <div className="col-span-3 flex flex-col gap-1.5 min-h-0">
          <div className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">AUXILIARY PUMPS</div>
          <StateButton
            label="CONDENSATE PUMPS"
            state={condensatePumps ? 'on' : 'off'}
            onClick={() => setCondensatePumps((v) => !v)}
          />
          <StateButton
            label="CIRCULATING WATER"
            state={circulatingWater ? 'on' : 'off'}
            onClick={() => setCirculatingWater((v) => !v)}
          />
          <div className="flex-1" />
          {/* BRU-K bypass valve */}
          <label className="flex flex-col gap-1 text-[10px] font-mono text-zinc-400 shrink-0">
            <span className="flex items-center justify-between">
              <span>BRU-K BYPASS VALVE</span>
              <span className="tabular-nums text-zinc-200">{brukValve}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={brukValve}
              onChange={(e) => setBrukValve(Number(e.target.value))}
              aria-label="BRU-K bypass valve opening percent"
              className="w-full accent-amber-500"
            />
          </label>
          <StateButton label="BRU-K AUTO" state={brukAuto ? 'on' : 'off'} onClick={() => setBrukAuto((v) => !v)} />
        </div>

        {/* Main circulation pumps MCP 1–8 */}
        <div className="col-span-5 flex flex-col gap-1.5 min-h-0">
          <div className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">MAIN CIRCULATION PUMPS</div>
          <div className="grid grid-cols-2 gap-1.5 auto-rows-min">
            {range(MCP_COUNT).map((i) => (
              <StateButton
                key={`mcp-${i + 1}`}
                label={`MCP ${i + 1}`}
                state={mcp[i] ? 'on' : 'off'}
                onClick={() => toggle(setMcp, i)}
              />
            ))}
          </div>
        </div>

        {/* Feedwater pumps FW 1–4 */}
        <div className="col-span-4 flex flex-col gap-1.5 min-h-0">
          <div className="text-[10px] font-mono text-zinc-400 tracking-widest shrink-0">FEEDWATER PUMPS</div>
          <div className="flex flex-col gap-1.5">
            {range(FW_COUNT).map((i) => (
              <StateButton
                key={`fw-${i + 1}`}
                label={`FW ${i + 1}`}
                state={fw[i] ? 'on' : 'off'}
                onClick={() => toggle(setFw, i)}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
