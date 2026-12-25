import { dockToStockOf, medianMinutes, type StockedReceipt } from '../domain/dock-to-stock';

const at = (time: string) => new Date(`2026-12-07T${time}Z`);

const receipt: StockedReceipt = {
  gateInAt: at('08:00:00'),
  confirmedAt: at('10:00:00'),
  releases: null,
};

describe('dock-to-stock', () => {
  it('#1275 TC1 takes the middle value, or the mean of the two middle ones rounded down', () => {
    expect(medianMinutes([300, 60, 180, 120])).toBe(150);
    expect(medianMinutes([1000, 90, 200])).toBe(200);
    expect(medianMinutes([60, 61])).toBe(60);
    expect(medianMinutes([])).toBeNull();
  });

  it('#1275 TC2 ends at the confirmation without an inspection, and drops the seconds', () => {
    expect(dockToStockOf({ ...receipt, confirmedAt: at('10:00:59') })).toEqual({
      state: 'measured',
      minutes: 120,
    });
  });

  it.each([
    { released: 'after the confirmation', lastReleasedAt: at('15:00:00'), minutes: 420 },
    { released: 'before the confirmation', lastReleasedAt: at('09:00:00'), minutes: 120 },
  ])(
    '#1275 TC3 ends at the later instant when the last lot is released $released',
    ({ lastReleasedAt, minutes }) => {
      const releases = { openRequests: 0, lastReleasedAt };
      expect(dockToStockOf({ ...receipt, releases })).toEqual({ state: 'measured', minutes });
    },
  );

  it('#1275 TC3 waits while a lot is still to be decided', () => {
    const releases = { openRequests: 1, lastReleasedAt: at('15:00:00') };
    expect(dockToStockOf({ ...receipt, releases })).toEqual({ state: 'waiting' });
  });

  it('#1275 TC4 leaves out a receipt of which nothing was released', () => {
    const releases = { openRequests: 0, lastReleasedAt: null };
    expect(dockToStockOf({ ...receipt, releases })).toEqual({ state: 'left_out' });
  });

  it.each([
    { inspected: 'released later', releases: { openRequests: 0, lastReleasedAt: at('15:00:00') } },
    { inspected: 'still open', releases: { openRequests: 1, lastReleasedAt: null } },
  ])(
    '#1275 TC4 leaves out a receipt confirmed before a later delivery came in, $inspected',
    ({ releases }) => {
      const later = { ...receipt, gateInAt: at('11:00:00'), releases };
      expect(dockToStockOf(later)).toEqual({ state: 'left_out' });
    },
  );
});
