import type { CSSProperties, JSX } from 'react';

/**
 * AnnunciatorBank — compact full-width 20-tile Soviet annunciator fascia for the
 * RBMK-1000 control room.
 *
 * Layout: 4 banks × 5 tiles = 20 tiles spanning FULL width of top fascia
 * (grid-cols-4 gap-1.5). Each tile is a backlit button: inactive tiles sit dim,
 * active alarms glow. Tile text is `font-mono tabular-nums`. Every tile carries
 * a `data-alarm` attribute holding the alarm name.
 *
 * The separate ACK/SILENCE fascia box has been removed — a compact ACK/SILENCE
 * pill button is now docked directly inside the top telemetry bar next to
 * HUD OFF / ESC.
 */
export interface AnnunciatorBankProps {
  /** Alarm name → active flag. Missing keys are treated as inactive. */
  alarms: Record<string, boolean>;
}

/** The 20 annunciator tiles, in fascia order (4 banks × 5 tiles). */
export const ALARM_TILES = [
  'AZ-5 SCRAM',
  'PERIOD < 10S',
  'POWER HIGH',
  'VOID COEFF +',
  'XENON PIT',
  'DRUM LVL LOW',
  'DRUM LVL HIGH',
  'DRUM PRESS HI',
  'CORE FLOW LOW',
  'MCP TRIP',
  'FEEDWATER LOW',
  'BRU-K OPEN',
  'TSV CLOSED',
  'TURBINE TRIP',
  'OVERSPEED',
  'GRID SYNC OK',
  'AR IN AUTO',
  'INTERLOCKS BYP',
  'CONDENSATE OK',
  'CIRC WATER OK',
] as const;

/** Name of a single annunciator alarm tile. */
export type AnnunciatorAlarmName = (typeof ALARM_TILES)[number];

const BANK_COUNT = 4;
const TILES_PER_BANK = 5;

/** Split the 20 tiles into 4 banks of 5, preserving order. */
const BANKS: readonly (readonly AnnunciatorAlarmName[])[] = Array.from(
  { length: BANK_COUNT },
  (_, bank) =>
    ALARM_TILES.slice(
      bank * TILES_PER_BANK,
      bank * TILES_PER_BANK + TILES_PER_BANK,
    ),
);

const FASCIA_CLASSES =
  'w-full grid grid-cols-4 gap-1.5 font-mono tabular-nums';

const BANK_CLASSES = [
  'flex min-w-0 flex-1 basis-0 flex-col gap-1',
  'rounded-md border-2 border-zinc-800 bg-zinc-950 p-1.5',
  'shadow-[inset_0_0_14px_rgba(0,0,0,0.9)]',
].join(' ');

const TILE_BASE_CLASSES = [
  'relative flex min-h-[44px] w-full min-w-0 items-center justify-center',
  'rounded-[3px] border px-1.5 py-1.5 text-center',
  'font-mono text-[10px] font-semibold uppercase leading-tight tracking-wide tabular-nums',
  'transition-[background-color,border-color,box-shadow,color,opacity] duration-150',
  'select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400',
].join(' ');

/** Inactive backlit tile: dim red, recessed. */
const TILE_OFF_CLASSES = 'border-[#3a1a1a] bg-[#140808] text-[#8a4a4a] opacity-70';

/** Active backlit tile: bright, glowing. */
const TILE_ON_CLASSES = 'border-[#ff6b6b] bg-[#c81e1e] text-[#fff7f7] opacity-100';

const TILE_OFF_STYLE: CSSProperties = {
  boxShadow: 'inset 0 0 6px rgba(0, 0, 0, 0.85)',
};

const TILE_ON_STYLE: CSSProperties = {
  boxShadow:
    '0 0 12px 2px rgba(220, 38, 38, 0.85), inset 0 0 8px rgba(255, 255, 255, 0.25)',
  textShadow: '0 0 6px rgba(255, 255, 255, 0.85)',
};

export function AnnunciatorBank({ alarms }: AnnunciatorBankProps): JSX.Element {
  return (
    <section
      aria-label="RBMK-1000 annunciator bank"
      className={FASCIA_CLASSES}
    >
      {BANKS.map((tiles, bankIndex) => (
        <div
          key={tiles.join('|')}
          data-bank={bankIndex + 1}
          className={BANK_CLASSES}
        >
          {tiles.map((name) => {
            const active = alarms[name] === true;
            return (
              <button
                key={name}
                type="button"
                data-alarm={name}
                data-active={active ? 'true' : 'false'}
                aria-pressed={active}
                className={[
                  TILE_BASE_CLASSES,
                  active ? TILE_ON_CLASSES : TILE_OFF_CLASSES,
                ].join(' ')}
                style={active ? TILE_ON_STYLE : TILE_OFF_STYLE}
              >
                <span className="block w-full whitespace-normal break-words">
                  {name}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </section>
  );
}

export default AnnunciatorBank;