import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyStockState, stockStatesPackSchema, type StockStateInput } from '../domain';

const packFile = join(__dirname, '../../../packs/industry/apparel/inventory/stock-states.json');
const apparelStates = stockStatesPackSchema.parse(JSON.parse(readFileSync(packFile, 'utf8')));

const storedLine: StockStateInput = {
  locationType: 'storage',
  status: 'available',
  statusReason: null,
};

function stateOf(line: Partial<StockStateInput>): string {
  return classifyStockState(apparelStates.rules, { ...storedLine, ...line });
}

describe('apparel pack stock states', () => {
  it('INV-T08 TC2 calls a line in a receiving location received', () => {
    expect(stateOf({ locationType: 'receiving' })).toBe('received');
  });

  it('PACK-T01 TC1 shows a hold or a rejection in a receiving location by its status', () => {
    const receiving = { locationType: 'receiving' } as const;
    expect(stateOf({ ...receiving, status: 'quality_hold', statusReason: 'awaiting_qc' })).toBe(
      'qc_pending',
    );
    expect(stateOf({ ...receiving, status: 'blocked', statusReason: 'rejected' })).toBe('rejected');
  });

  it('PACK-T01 TC2 keeps available stock received in receiving and available in storage', () => {
    expect(stateOf({ locationType: 'receiving', status: 'available' })).toBe('received');
    expect(stateOf({ locationType: 'storage', status: 'available' })).toBe('available');
  });

  it('INV-T08 TC2 splits quality hold by whether the reason is awaiting QC', () => {
    expect(stateOf({ status: 'quality_hold', statusReason: 'awaiting_qc' })).toBe('qc_pending');
    expect(stateOf({ status: 'quality_hold', statusReason: 'dye_check' })).toBe('qc_hold');
    expect(stateOf({ status: 'quality_hold' })).toBe('qc_hold');
  });

  it('INV-T08 TC2 calls damaged stock rejected', () => {
    expect(stateOf({ status: 'damaged' })).toBe('rejected');
  });

  it('INV-T08 TC2 calls blocked stock rejected only when the reason says so', () => {
    expect(stateOf({ status: 'blocked', statusReason: 'rejected' })).toBe('rejected');
    expect(stateOf({ status: 'blocked' })).toBe('quarantine');
    expect(stateOf({ status: 'blocked', statusReason: 'recall' })).toBe('quarantine');
  });

  it('INV-T08 TC2 calls stock in a quality location quarantine', () => {
    expect(stateOf({ locationType: 'quality' })).toBe('quarantine');
  });

  it('INV-T08 TC2 calls available stock in a storage location available', () => {
    expect(stateOf({})).toBe('available');
  });
});
