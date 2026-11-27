import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ALARM_TILES, AnnunciatorBank } from './AnnunciatorBank';

const EXPECTED_TILES = [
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
];

describe('AnnunciatorBank', () => {
  it('renders 20 alarm tiles', () => {
    const { container } = render(
      <AnnunciatorBank alarms={{}} onAck={vi.fn()} onSilence={vi.fn()} />,
    );

    const tiles = container.querySelectorAll('[data-alarm]');
    expect(tiles).toHaveLength(20);
  });

  it('renders the 20 tiles in order across 4 banks of 5', () => {
    const { container } = render(
      <AnnunciatorBank alarms={{}} onAck={vi.fn()} onSilence={vi.fn()} />,
    );

    const names = Array.from(
      container.querySelectorAll('[data-alarm]'),
      (tile) => tile.getAttribute('data-alarm'),
    );
    expect(names).toEqual(EXPECTED_TILES);
    expect([...ALARM_TILES]).toEqual(EXPECTED_TILES);

    const banks = container.querySelectorAll('[data-bank]');
    expect(banks).toHaveLength(4);
    for (const bank of banks) {
      expect(bank.querySelectorAll('[data-alarm]')).toHaveLength(5);
    }
  });
});
