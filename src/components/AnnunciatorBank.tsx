import type { CSSProperties, JSX } from 'react';

/**
 * AnnunciatorBank — Full-width 20-tile Soviet annunciator fascia for RBMK-1000 control room.
 *
 * Layout: 4 banks × 5 tiles = 20 tiles spanning full width (grid-cols-4 gap-1.5).
 * Each tile is a backlit button: inactive tiles sit dim, active alarms glow.
 * Tile text is `font-mono tabular-nums`. Every tile carries `data-alarm` attribute.
 * The separate ACK/SILENCE fascia box has been removed — a compact ACK/SILENCE
 * pill button is now docked directly inside the top telemetry bar next to HUD OFF / ESC.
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

/** Determine tile variant based on alarm name and state */
function getTileVariant(name: AnnunciatorAlarmName, active: boolean): 'off' | 'on' | 'status-on' | 'status-off' | 'warning' {
  if (!active) {
    // Check if this is a status tile (not an alarm)
    const statusTiles: AnnunciatorAlarmName[] = [
      'GRID SYNC OK',
      'AR IN AUTO',
      'INTERLOCKS BYP',
      'CONDENSATE OK',
      'CIRC WATER OK',
    ];
    if (statusTiles.includes(name)) {
      return 'status-off';
    }
    return 'off';
  }

  // Active alarm tiles
  const criticalAlarms: AnnunciatorAlarmName[] = [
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
  ];

  const warningAlarms: AnnunciatorAlarmName[] = [
    // Add any amber/warning alarms here if needed
  ];

  if (criticalAlarms.includes(name)) return 'on';
  if (warningAlarms.includes(name)) return 'warning';

  // Status tiles that are "on" = good/nominal
  const statusTiles: AnnunciatorAlarmName[] = [
    'GRID SYNC OK',
    'AR IN AUTO',
    'INTERLOCKS BYP',
    'CONDENSATE OK',
    'CIRC WATER OK',
  ];
  if (statusTiles.includes(name)) return 'status-on';

  return 'on';
}

const FASCIA_CLASSES =
  'w-full font-mono tabular-nums animate-fade-in';

export function AnnunciatorBank({ alarms }: AnnunciatorBankProps): JSX.Element {
  return (
    <section
      aria-label="RBMK-1000 annunciator bank"
      className={FASCIA_CLASSES}
      role="region"
      data-testid="annunciator-bank"
    >
      <div className="annunciator-fascia" data-light-source="true">
        {BANKS.map((tiles, bankIndex) => (
          <div
            key={tiles.join('|')}
            data-bank={bankIndex + 1}
            className="annunciator-bank"
          >
            {tiles.map((name) => {
              const active = alarms[name] === true;
              const variant = getTileVariant(name, active);

              const variantClasses = {
                off: 'annunciator-tile-off',
                on: 'annunciator-tile-on',
                'status-on': 'annunciator-tile-status-on',
                'status-off': 'annunciator-tile-status-off',
                warning: 'annunciator-tile-warning',
              }[variant];

              return (
                <button
                  key={name}
                  type="button"
                  data-alarm={name}
                  data-active={active ? 'true' : 'false'}
                  data-variant={variant}
                  aria-pressed={active}
                  className={variantClasses}
                  data-light-source={active ? 'true' : undefined}
                  data-light-intensity={active ? 1 : 0}
                >
                  <span className="block w-full whitespace-normal break-words leading-tight">
                    {name}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

export default AnnunciatorBank;