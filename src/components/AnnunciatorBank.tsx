import type { CSSProperties, JSX } from 'react';

/**
 * AnnunciatorBank — full-width 20-tile Soviet annunciator fascia for the
 * RBMK-1000 control room.
 *
 * Layout: a flex row of 4 side-by-side dark-bezel banks × 5 backlit alarm
 * tiles (20 tiles total), followed by an ACK / SILENCE control at the end.
 * Each tile is a backlit button: inactive tiles sit dim, active alarms glow.
 * Tile text is `font-mono tabular-nums`. Every tile carries a `data-alarm`
 * attribute holding the alarm name.
 */
export interface AnnunciatorBankProps {
  /** Alarm name → active flag. Missing keys are treated as inactive. */
  alarms: Record<string, boolean>;
  /** Acknowledge callback for the trailing ACK / SILENCE control. */
  onAck: () => void;
  /** Silence callback for the trailing ACK / SILENCE control. */
  onSilence: () => void;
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

const CONTROL_CLASSES = [
  'inline-flex items-center justify-center',
  'rounded-[3px] border border-zinc-700 bg-zinc-900 px-3 py-2',
  'font-mono text-[10px] font-semibold uppercase leading-tight tracking-wide tabular-nums',
  'text-zinc-200 transition-colors hover:border-red-400 hover:text-red-200',
  'select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400',
].join(' ');

export function AnnunciatorBank({
  alarms,
  onAck,
  onSilence,
}: AnnunciatorBankProps): JSX.Element {
  return (
    <section
      aria-label="RBMK-1000 annunciator bank"
      className="w-full font-mono tabular-nums"
    >
      <div className="flex w-full flex-row items-stretch gap-2">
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

        {/* Trailing ACK / SILENCE control, after the 20 annunciator tiles. */}
        <div
          data-control="ack-silence"
          className={`${BANK_CLASSES} justify-center`}
        >
          <button
            type="button"
            data-action="ack-silence"
            className={CONTROL_CLASSES}
            onClick={() => {
              onAck();
              onSilence();
            }}
          >
            ACK / SILENCE
          </button>
        </div>
      </div>
    </section>
  );
}

export default AnnunciatorBank;
