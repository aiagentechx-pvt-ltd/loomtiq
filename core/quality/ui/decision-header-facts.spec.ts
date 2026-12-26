import { describe, expect, it } from 'vitest';
import type { InspectionRun } from '@loomtiq/contracts';
import { decisionStateKey, decisionSubtitle, uninspectedCounts } from './decision-header-facts';
import { readyRequestSample } from './quality-decision-sample';

const text = {
  due: (date: string) => `Due ${date}`,
  at: (place: { code: string; name: string }) => `At ${place.code} ${place.name}`,
  units: (count: number) => `Handling units: ${count}`,
};

const fullRequest = {
  ...readyRequestSample,
  variant: { id: '0199b2a0-7c31-7abc-8def-040000000001', code: 'V-1', label: 'Zinc coated' },
  dueDate: '2026-12-03',
  place: {
    locationId: '0199b2a0-7c31-7abc-8def-050000000001',
    code: 'INS-01',
    name: 'Inspection area',
  },
};

describe('decision header facts', () => {
  it('INS-U6 TC2 joins the parts in order', () => {
    expect(decisionSubtitle(fullRequest, text)).toBe(
      'INSP-00001 · SUP-001 First Supplier · ITEM-100 Steel bolt M8 · Zinc coated · 12.5 KG · Due 3 Dec 2026 · At INS-01 Inspection area',
    );
  });

  it('INS-U6 TC2 leaves out the parts the request does not have', () => {
    expect(decisionSubtitle({ ...readyRequestSample, supplier: null }, text)).toBe(
      'INSP-00001 · ITEM-100 Steel bolt M8 · 12.5 KG',
    );
  });

  it('INS-U6 TC4 shows the place when there is one and nothing when there is none', () => {
    expect(decisionSubtitle(fullRequest, text)).toContain('At INS-01 Inspection area');
    expect(decisionSubtitle({ ...fullRequest, place: null }, text)).not.toContain('At ');
  });

  it('QUA-U5 TC3 puts the unit count in the header only for a request made of units', () => {
    expect(decisionSubtitle({ ...fullRequest, unitCount: 3 }, text)).toContain('Handling units: 3');
    expect(decisionSubtitle(fullRequest, text)).not.toContain('Handling units');
  });

  it('INS-U6 TC3 says a decision is needed for ready and awaiting requests only', () => {
    expect(decisionStateKey('ready')).toBe('quality.disposition.decisionNeeded');
    expect(decisionStateKey('awaiting_decision')).toBe('quality.disposition.decisionNeeded');
    expect(decisionStateKey('decided')).toBe('quality.state.decided');
    expect(decisionStateKey('requested')).toBe('quality.state.requested');
  });
});

describe('units the results table leaves out', () => {
  const unit = (number: number): InspectionRun['units'][number] => ({
    inspectionUnitId: `0199b2a0-7c31-7abc-8def-0a000000000${number}`,
    stockKeyId: null,
    label: `UNIT-${number}`,
    quantity: null,
    state: 'finished',
    measurements: [],
    defects: [],
    score: null,
    scoreIsLive: false,
    missingCharacteristics: [],
    earlierResult: null,
    lotCode: null,
    sampleOrigin: null,
    removal: null,
    piecesChecked: null,
  });
  const run = (unitsInspected: number): InspectionRun => ({
    inspectionId: '0199b2a0-7c31-7abc-8def-0b0000000001',
    requestId: readyRequestSample.requestId,
    requestVersion: 1,
    requestState: 'awaiting_decision',
    state: 'finished',
    standard: {
      code: 'standard_a',
      version: 1,
      label: 'Standard A',
      unitLabel: 'Unit',
      minimumUnits: 4,
    },
    units: [unit(1), unit(2), unit(3), unit(4), unit(5)],
    lotResult: { verdict: 'pass', grade: null, measures: [], unitsInspected, rounds: 1 },
    round: 1,
    furtherUnits: null,
    sample: null,
  });

  it('#957 TC2 counts the inspected units not listed and the units not inspected', () => {
    expect(uninspectedCounts(run(12), 40)).toEqual({ moreInspected: 7, notInspected: 28 });
  });

  it('#957 TC2 leaves "not inspected" out when the request has no unit count', () => {
    expect(uninspectedCounts(run(5), undefined)).toEqual({ moreInspected: 0, notInspected: 0 });
  });
});
