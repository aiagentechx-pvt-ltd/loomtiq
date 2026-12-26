import { figureOf } from '../application/read-arrival-packages';

describe('arrival figures', () => {
  it('#2083 TC2 counts the packages of an unknown stage in no figure', () => {
    const arrival = { stage: 'later_stage', isGatedIn: true, isDueInNextSevenDays: true };

    expect(figureOf(arrival)).toBeNull();
    expect(figureOf({ ...arrival, stage: 'unloading' })).toBe('atGateOrUnloading');
  });
});
