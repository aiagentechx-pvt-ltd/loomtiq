import { describe, expect, it } from 'vitest';
import { oldestOverdueName, tileFigure, turnaroundFigure } from './worklist-tile-figures';

describe('worklist tile figures', () => {
  it('INS-U5 TC7 maps an unknown count to null and a known zero to "0"', () => {
    expect(tileFigure([], 'awaiting_decision')).toBeNull();
    expect(tileFigure([{ state: 'ready', count: 4 }], 'awaiting_decision')).toBeNull();
    expect(tileFigure([{ state: 'awaiting_decision', count: 0 }], 'awaiting_decision')).toBe('0');
    expect(tileFigure([{ state: 'awaiting_decision', count: 12 }], 'awaiting_decision')).toBe('12');
  });

  it('#1826 TC2 maps a missing median to null and a whole hour to hours', () => {
    expect(turnaroundFigure(null)).toBeNull();
    expect(turnaroundFigure(1260)).toBe('21 h');
    expect(turnaroundFigure(45)).toBe('45 min');
  });

  it('#1826 TC1 names the oldest overdue request', () => {
    expect(
      oldestOverdueName({
        dueToday: 1,
        overdue: 1,
        oldestOverdue: {
          requestId: '0199b2a0-7c31-7abc-8def-000000000010',
          number: 'IR-1',
          dueDate: '2026-12-23',
        },
        awaitingDecision: 0,
        turnaround: { medianMinutes: 60, windowDays: 30 },
      }),
    ).toBe('IR-1');
  });
});
