import type { CSSProperties, JSX } from 'react';

/**
 * AnnunciatorBank — compact full-width 20-tile Soviet annunciator fascia for the
 * RBMK-1000 control room.
 *
 * Layout: 4 banks × 5 tiles = 20 tiles spanning FULL width of top fascia
 * (grid-cols-4 gap-1.5). Each tile is a backlit button: inactive tiles sit dim,
 * active alarms glow.
 *
 * 3-COLOR SEMANTICS:
 *   • RED = emergency — blinking pulse, only for critical alarms (AZ-5, scram, etc.)
 *   • AMBER = warning — steady glow, for caution conditions
 *   • WHITE = normal / system OK — steady, not blinking, always-on indicators
 *
 * Inactive tiles are dim neutral (gray). Only emergency tiles blink.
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

/** Which severity class each alarm maps to. */
const ALARM_SEVERITY: Record<AnnunciatorAlarmName, 'emergency' | 'warning' | 'normal'> = {
  'AZ-5 SCRAM': 'emergency',
  'PERIOD < 10S': 'emergency',
  'POWER HIGH': 'emergency',
  'VOID COEFF +': 'warning',
  'XENON PIT': 'warning',
  'DRUM LVL LOW': 'warning',
  'DRUM LVL HIGH': 'warning',
  'DRUM PRESS HI': 'warning',
  'CORE FLOW LOW': 'warning',
  'MCP TRIP': 'warning',
  'FEEDWATER LOW': 'warning',
  'BRU-K OPEN': 'normal',
  'TSV CLOSED': 'normal',
  'TURBINE TRIP': 'warning',
  'OVERSPEED': 'emergency',
  'GRID SYNC OK': 'normal',
  'AR IN AUTO': 'normal',
  'INTERLOCKS BYP': 'warning',
  'CONDENSATE OK': 'normal',
  'CIRC WATER OK': 'normal',
};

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
  'rounded-md border border-[#504945] bg-[#1d2021] p-1.5',
  'shadow-[inset_0_0_14px_rgba(0,0,0,0.7)]',
  'backdrop-blur-sm',
].join(' ');

const TILE_BASE_CLASSES = [
  'relative flex min-h-[44px] w-full min-w-0 items-center justify-center',
  'rounded-[3px] border px-1.5 py-1.5 text-center',
  'font-mono text-[10px] font-semibold uppercase leading-tight tracking-wide tabular-nums',
  'transition-[background-color,border-color,box-shadow,color,opacity] duration-150',
  'select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400',
].join(' ');

/** Inactive backlit tile: dim neutral, recessed. */
const TILE_OFF_CLASSES =
  'border-[#504945] bg-[#3c3836]/40 text-[#7c6f64] opacity-70';

const TILE_OFF_STYLE: CSSProperties = {
  boxShadow: 'inset 0 0 6px rgba(0, 0, 0, 0.6)',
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
            const severity = ALARM_SEVERITY[name] ?? 'normal';
            let tileClasses: string;
            let tileStyle: CSSProperties;

            if (!active) {
              tileClasses = TILE_OFF_CLASSES;
              tileStyle = TILE_OFF_STYLE;
            } else if (severity === 'emergency') {
              tileClasses =
                'border-[#fb4934] bg-[#fb4934]/25 text-[#fbf1c7] opacity-100 annunciator-tile-emergency';
              tileStyle = {
                boxShadow:
                  '0 0 18px rgba(251, 73, 52, 0.55), inset 0 0 6px rgba(255, 255, 255, 0.2)',
                textShadow: '0 0 6px rgba(255, 255, 255, 0.85)',
              };
            } else if (severity === 'warning') {
              tileClasses =
                'border-[#fabd2f] bg-[#fabd2f]/20 text-[#fbf1c7] opacity-100 annunciator-tile-warning';
              tileStyle = {
                boxShadow:
                  '0 0 14px rgba(250, 189, 47, 0.45), inset 0 0 6px rgba(255, 255, 255, 0.2)',
                textShadow: '0 0 6px rgba(255, 255, 255, 0.85)',
              };
            } else {
              /* normal — white/bright, steady, not blinking */
              tileClasses =
                'border-[#ebdbb2] bg-[#ebdbb2]/15 text-[#fbf1c7] opacity-100 annunciator-tile-normal';
              tileStyle = {
                boxShadow:
                  '0 0 10px rgba(251, 241, 199, 0.25), inset 0 0 6px rgba(255, 255, 255, 0.2)',
                textShadow: '0 0 6px rgba(255, 255, 255, 0.85)',
              };
            }

            return (
              <button
                key={name}
                type="button"
                data-alarm={name}
                data-active={active ? 'true' : 'false'}
                data-severity={severity}
                aria-pressed={active}
                className={[TILE_BASE_CLASSES, tileClasses].join(' ')}
                style={tileStyle}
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
