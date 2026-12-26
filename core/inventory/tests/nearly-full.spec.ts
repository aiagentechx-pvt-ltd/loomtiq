import { byFullestFirst, isNearlyFull } from '../domain/nearly-full';

describe('nearly full places', () => {
  it.each([
    { used: 79, capacityUnits: 100, nearlyFull: false },
    { used: 80, capacityUnits: 100, nearlyFull: true },
    { used: 2, capacityUnits: 3, nearlyFull: false },
    { used: 5, capacityUnits: 4, nearlyFull: true },
  ])(
    '#1771 TC1 $used of $capacityUnits at 80 percent: $nearlyFull',
    ({ used, capacityUnits, nearlyFull }) => {
      expect(isNearlyFull({ used, capacityUnits }, 80)).toBe(nearlyFull);
    },
  );

  it('#1771 sorts by the share in use, not by the count', () => {
    const half = { used: 50, capacityUnits: 100 };
    const full = { used: 3, capacityUnits: 3 };
    const overfull = { used: 3, capacityUnits: 2 };

    expect([half, full, overfull].sort(byFullestFirst)).toEqual([overfull, full, half]);
  });
});
