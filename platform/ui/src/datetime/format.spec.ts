import { describe, expect, it } from 'vitest';
import {
  branchCalendarDateToUtc,
  branchPlainDate,
  formatBranchDate,
  formatBranchDateTime,
  formatBranchRecent,
  formatBranchTime,
} from './format';

describe('branch clock', () => {
  it('renders a UTC instant in Asia/Kolkata', () => {
    const utc = '2026-10-26T03:44:00.000Z';
    expect(formatBranchDate(utc, 'Asia/Kolkata')).toBe('26 Oct 2026');
    expect(formatBranchTime(utc, 'Asia/Kolkata')).toBe('09:14');
    expect(formatBranchDateTime(utc, 'Asia/Kolkata')).toBe('26 Oct 2026, 09:14');
  });

  it('moves the calendar date across the zone boundary', () => {
    expect(formatBranchDate('2026-10-25T20:00:00.000Z', 'Asia/Kolkata')).toBe('26 Oct 2026');
    expect(formatBranchTime('2026-10-25T20:00:00.000Z', 'Asia/Kolkata')).toBe('01:30');
  });

  it('stores a picked calendar date as UTC midnight in the branch zone', () => {
    const utc = branchCalendarDateToUtc(2026, 10, 26, 'Asia/Kolkata');
    expect(formatBranchDate(utc, 'Asia/Kolkata')).toBe('26 Oct 2026');
    expect(formatBranchTime(utc, 'Asia/Kolkata')).toBe('00:00');
  });

  it('reads the branch calendar date of an instant', () => {
    expect(branchPlainDate('2026-10-25T20:00:00.000Z', 'Asia/Kolkata')).toBe('2026-10-26');
    expect(branchPlainDate('2026-10-25T20:00:00.000Z', 'UTC')).toBe('2026-10-25');
    expect(
      branchPlainDate(branchCalendarDateToUtc(2026, 3, 9, 'Asia/Kolkata'), 'Asia/Kolkata'),
    ).toBe('2026-03-09');
  });
});

describe('formatBranchRecent', () => {
  const now = '2026-11-24T06:30:00.000Z'; // Tue 24 Nov, 12:00 in Asia/Kolkata

  it('shows the time on the same branch day', () => {
    expect(formatBranchRecent('2026-11-24T04:22:00.000Z', now, 'Asia/Kolkata')).toBe('09:52');
  });

  it('shows the weekday for the six days before', () => {
    expect(formatBranchRecent('2026-11-23T04:22:00.000Z', now, 'Asia/Kolkata')).toBe('Mon');
    expect(formatBranchRecent('2026-11-18T04:22:00.000Z', now, 'Asia/Kolkata')).toBe('Wed');
  });

  it('shows the day and month when older', () => {
    expect(formatBranchRecent('2026-11-17T04:22:00.000Z', now, 'Asia/Kolkata')).toBe('17 Nov');
  });

  it('goes by the branch day, not the UTC day', () => {
    // 23 Nov 19:00 UTC is already 24 Nov 00:30 at the branch.
    expect(formatBranchRecent('2026-11-23T19:00:00.000Z', now, 'Asia/Kolkata')).toBe('00:30');
  });
});
