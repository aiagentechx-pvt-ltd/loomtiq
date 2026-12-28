import { newestReceipt, stageOf, type StagedReceipt } from '../domain/inbound-stage';

const COMPLETED_AT = new Date('2026-12-24T10:00:00Z');

function receipt(id: string, overrides: Partial<StagedReceipt> = {}): StagedReceipt {
  return { id, status: 'draft', unloadingCompletedAt: null, confirmedAt: null, ...overrides };
}

function confirmedOn(day: string, id: string): StagedReceipt {
  return receipt(id, {
    status: 'confirmed',
    unloadingCompletedAt: COMPLETED_AT,
    confirmedAt: new Date(`${day}T12:00:00Z`),
  });
}

describe('the stage of an expected receipt', () => {
  it('#1276 TC4 is decided by the newest draft, and by a confirmed goods receipt before any draft', () => {
    const older = receipt('a', { unloadingCompletedAt: COMPLETED_AT });
    const newer = receipt('b');
    const confirmed = confirmedOn('2026-12-24', '0');
    const newestOf = (receipts: StagedReceipt[]) => newestReceipt({ receipts, hasRest: false });

    expect(newestOf([older, newer])).toBe(newer);
    expect(newestOf([older, newer, confirmed])).toBe(confirmed);
    expect(newestOf([])).toBeUndefined();
  });

  it('#2104 TC6 is decided by the draft of a rest, or else by the part confirmed last', () => {
    const first = confirmedOn('2026-12-24', 'b');
    const last = confirmedOn('2026-12-25', 'a');
    const draft = receipt('0');

    expect(newestReceipt({ receipts: [first, last], hasRest: true })).toBe(last);
    expect(newestReceipt({ receipts: [first, last, draft], hasRest: true })).toBe(draft);
  });

  it.each([
    ['expected', []],
    ['unloading', [receipt('a')]],
    ['in_review', [receipt('a', { unloadingCompletedAt: COMPLETED_AT })]],
    ['confirmed', [confirmedOn('2026-12-24', 'a')]],
  ])('#1276 TC4 is %s', (stage, receipts) => {
    expect(stageOf({ receipts, hasRest: false })).toBe(stage);
  });

  it.each([
    ['part_received', []],
    ['unloading', [receipt('b')]],
    ['in_review', [receipt('b', { unloadingCompletedAt: COMPLETED_AT })]],
  ])('#2104 TC2 with a rest is %s', (stage, drafts) => {
    const receipts = [confirmedOn('2026-12-24', 'a'), ...drafts];

    expect(stageOf({ receipts, hasRest: true })).toBe(stage);
  });
});
