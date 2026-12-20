import type { UnloadingEvent } from '@loomtiq/contracts';
import { translate } from '@loomtiq/ui/shell';
import { describe, expect, it } from 'vitest';
import { unloadingActivityRows } from './receiving-activity';

const ravi = { id: '0199b2a0-7c31-7abc-8def-0000000000a1', name: 'Ravi' };

function event(action: UnloadingEvent['action'], at: string, reason: string | null = null) {
  return { action, at, reason, by: ravi } satisfies UnloadingEvent;
}

describe('unloading activity rows', () => {
  it('RCV-U3 TC4 puts the newest event first and names the reason and the actor', () => {
    const rows = unloadingActivityRows(
      [
        event('start', '2026-12-01T09:00:00.000Z'),
        event('pause', '2026-12-01T09:58:00.000Z', 'Forklift unavailable'),
        event('resume', '2026-12-01T10:12:00.000Z'),
      ],
      translate,
    );

    expect(rows.map((row) => row.text)).toEqual([
      'Unloading resumed',
      'Paused: Forklift unavailable',
      'Unloading started',
    ]);
    expect(rows.every((row) => row.actor === 'Ravi')).toBe(true);
  });

  it('RCV-U3 TC4 keeps the later recorded event first when two share an instant', () => {
    const rows = unloadingActivityRows(
      [event('start', '2026-12-01T09:00:00.000Z'), event('complete', '2026-12-01T09:00:00.000Z')],
      translate,
    );

    expect(rows.map((row) => row.text)).toEqual(['Unloading completed', 'Unloading started']);
    expect(new Set(rows.map((row) => row.key)).size).toBe(2);
  });

  it('RCV-U3 TC5 gives one row for each event', () => {
    expect(
      unloadingActivityRows(
        [
          event('start', '2026-12-01T09:00:00.000Z'),
          event('pause', '2026-12-01T09:10:00.000Z', 'Rain'),
        ],
        translate,
      ),
    ).toHaveLength(2);
  });

  it('RCV-U3 TC4 names a pause with no reason as plain Paused', () => {
    const rows = unloadingActivityRows(
      [event('pause', '2026-12-01T09:10:00.000Z', null)],
      translate,
    );

    expect(rows.map((row) => row.text)).toEqual(['Paused']);
  });

  it('RCV-U3 TC6 gives no rows when nothing has happened', () => {
    expect(unloadingActivityRows([], translate)).toEqual([]);
  });
});
