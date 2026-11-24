import type { FinancialYear } from '@loomtiq/contracts';
import { describe, expect, it } from 'vitest';
import { defaultYear, resolveYear } from './year';

function fy(id: string, state: 'open' | 'closed', isCurrent = false): FinancialYear {
  return {
    id,
    label: id,
    startsOn: '2026-04-01',
    endsOn: '2027-03-31',
    state,
    isCurrent,
    periods: [],
  };
}

const fy27 = fy('fy27', 'open', true);
const fy26 = fy('fy26', 'closed');
const fy25 = fy('fy25', 'closed');

describe('defaultYear', () => {
  it('takes the current year, else the newest open one, else the newest', () => {
    expect(defaultYear([fy27, fy26])).toBe(fy27);
    const open26 = fy('fy26', 'open');
    expect(defaultYear([fy('fy27', 'open'), open26].reverse())).toBe(open26);
    expect(defaultYear([fy26, fy25])).toBe(fy26);
    expect(defaultYear([])).toBeUndefined();
  });
});

describe('resolveYear', () => {
  it('has no year without years', () => {
    expect(resolveYear([], { id: 'fy27', open: true })).toBeNull();
  });

  it('starts in the default year when the tab holds none or one the list does not have', () => {
    expect(resolveYear([fy27, fy26], null)).toEqual({ year: fy27, moved: null });
    expect(resolveYear([fy27, fy26], { id: 'other', open: true })).toEqual({
      year: fy27,
      moved: null,
    });
  });

  it('keeps the held year, open or closed', () => {
    expect(resolveYear([fy27, fy26], { id: 'fy27', open: true })).toEqual({
      year: fy27,
      moved: null,
    });
    expect(resolveYear([fy27, fy26], { id: 'fy26', open: false })).toEqual({
      year: fy26,
      moved: null,
    });
  });

  it('moves off a year that closed while the tab held it, and names it', () => {
    expect(resolveYear([fy27, fy26], { id: 'fy26', open: true })).toEqual({
      year: fy27,
      moved: fy26,
    });
  });

  it('stays in a year that closed when there is no other year to go to', () => {
    expect(resolveYear([fy26, fy25], { id: 'fy26', open: true })).toEqual({
      year: fy26,
      moved: null,
    });
  });
});
