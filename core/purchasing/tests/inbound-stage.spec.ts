import { newestReceipt, stageOf, type StagedReceipt } from '../domain/inbound-stage';

const COMPLETED_AT = new Date('2026-12-24T10:00:00Z');

function receipt(id: string, overrides: Partial<StagedReceipt> = {}): StagedReceipt {
  return { id, status: 'draft', unloadingCompletedAt: null, ...overrides };
}

describe('the stage of an expected receipt', () => {
  it('#1276 TC4 is decided by the newest draft, and by a confirmed goods receipt before any draft', () => {
    const older = receipt('a', { unloadingCompletedAt: COMPLETED_AT });
    const newer = receipt('b');
    const confirmed = receipt('0', { status: 'confirmed' });
    expect(newestReceipt([older, newer])).toBe(newer);
    expect(newestReceipt([older, newer, confirmed])).toBe(confirmed);
    expect(newestReceipt([])).toBeUndefined();
  });

  it.each([
    ['expected', undefined],
    ['unloading', receipt('a')],
    ['in_review', receipt('a', { unloadingCompletedAt: COMPLETED_AT })],
    ['confirmed', receipt('a', { status: 'confirmed', unloadingCompletedAt: COMPLETED_AT })],
  ])('#1276 TC4 is %s', (stage, newest) => {
    expect(stageOf(newest)).toBe(stage);
  });
});
