import { isOfEarlierVisit, visitOfReceipt } from '../domain/visit-of-receipt';

const at = (time: string) => new Date(`2026-12-07T${time}Z`);

const firstVisit = { gateVisitId: 'v1', gateInAt: at('08:00:00') };
const secondVisit = { gateVisitId: 'v2', gateInAt: at('14:00:00') };
const twoVisits = [firstVisit, secondVisit];

describe('visit of a goods receipt', () => {
  it('#2108 TC1 picks the 14:00 visit when unloading started at 15:00', () => {
    expect(visitOfReceipt(twoVisits, at('15:00:00'))).toEqual(secondVisit);
  });

  it('#2108 TC2 picks the 08:00 visit when unloading started at 09:00', () => {
    expect(visitOfReceipt(twoVisits, at('09:00:00'))).toEqual(firstVisit);
  });

  it('#2108 TC3 picks the latest visit gated in before 15:30 when the timer never started', () => {
    expect(visitOfReceipt(twoVisits, at('15:30:00'))).toEqual(secondVisit);
  });

  it('#2108 TC4 picks no visit when unloading started before the first gate-in', () => {
    expect(visitOfReceipt(twoVisits, at('07:00:00'))).toBeNull();
  });

  it('#2108 TC5 counts a gate-in at exactly the start instant', () => {
    expect(visitOfReceipt(twoVisits, at('08:00:00'))).toEqual(firstVisit);
  });

  it('#2272 TC1 says goods unloaded at 09:00 came with a vehicle before the 14:00 one', () => {
    expect(isOfEarlierVisit(secondVisit, twoVisits, at('09:00:00'))).toBe(true);
  });

  it('#2272 TC2 says goods unloaded from 14:00 on came with the 14:00 vehicle', () => {
    expect(isOfEarlierVisit(secondVisit, twoVisits, at('14:00:00'))).toBe(false);
  });

  it('#2272 TC3 names no earlier vehicle when unloading started before the first gate-in', () => {
    expect(isOfEarlierVisit(firstVisit, [firstVisit], at('07:00:00'))).toBe(false);
  });
});
