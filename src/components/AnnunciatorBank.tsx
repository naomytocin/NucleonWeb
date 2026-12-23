import type { JSX } from 'react';

/**
 * AnnunciatorBank — compact 20-tile annunciator fascia for the RBMK-1000
 * control room.
 *
 * Layout: 4 banks × 5 tiles = 20 tiles. Each tile is a flat backlit annunciator
 * pill: inactive tiles sit dim and quiet, active tiles use the tone color of
 * their channel (alarm = danger, ok = success, status = info, warn = warning).
 * Unacknowledged alarm/warn tiles flash until ACK / SILENCE clears them.
 */
export interface AnnunciatorBankProps {
  /** Alarm name → active flag. Missing keys are treated as inactive. */
  alarms: Record<string, boolean>;
  /** Optional tone per tile. Defaults to `alarm` (red). */
  tones?: Partial<Record<string, AnnunciatorTone>>;
  /** Tiles that should flash until acknowledged. */
  flashing?: ReadonlySet<string>;
}

export type AnnunciatorTone = 'alarm' | 'ok' | 'status' | 'warn';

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
  (_, bank) => ALARM_TILES.slice(bank * TILES_PER_BANK, bank * TILES_PER_BANK + TILES_PER_BANK),
);

export function AnnunciatorBank({ alarms, tones, flashing }: AnnunciatorBankProps): JSX.Element {
  return (
    <section aria-label="RBMK-1000 annunciator bank" className="w-full grid grid-cols-1 gap-1 font-mono tabular-nums">
      {BANKS.map((tiles, bankIndex) => (
        <div key={tiles.join('|')} data-bank={bankIndex + 1} className="grid grid-cols-5 gap-1">
          {tiles.map((name) => {
            const active = alarms[name] === true;
            const tone: AnnunciatorTone = tones?.[name] ?? 'alarm';
            const flash = active && flashing?.has(name) === true;
            const lightState = active ? (tone === 'alarm' ? 'alarm' : tone === 'warn' ? 'warning' : 'on') : undefined;
            return (
              <button
                key={name}
                type="button"
                tabIndex={-1}
                data-alarm={name}
                data-active={active ? 'true' : 'false'}
                data-tone={tone}
                data-state={lightState}
                data-light-source={active ? 'true' : undefined}
                aria-pressed={active}
                className={['tile', flash ? 'tile-unacked' : ''].filter(Boolean).join(' ')}
              >
                <span className="block w-full whitespace-normal break-words">{name}</span>
              </button>
            );
          })}
        </div>
      ))}
    </section>
  );
}

export default AnnunciatorBank;
