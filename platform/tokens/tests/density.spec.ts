import { floorDensity } from '../src/density';

describe('floor density', () => {
  it('#562 TC1 sets 48px controls and 18px text, with rows tall enough for the controls', () => {
    expect(floorDensity.controlHeight).toBe(48);
    expect(floorDensity.fontSize).toBe(18);
    expect(floorDensity.rowHeight).toBeGreaterThanOrEqual(floorDensity.controlHeight);
  });
});
