import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  allocationPolicyPackSchema,
  classifyStockState,
  stockStatesPackSchema,
  type StockStateInput,
} from '../domain';

const packRoot = join(__dirname, '../../../packs/industry/apparel');

function readPackFile(path: string): unknown {
  return JSON.parse(readFileSync(join(packRoot, path), 'utf8'));
}

const apparelPolicies = allocationPolicyPackSchema.parse(
  readPackFile('inventory/allocation-policy.json'),
);
const apparelStates = stockStatesPackSchema.parse(readPackFile('inventory/stock-states.json'));
const englishMessages = readPackFile('i18n/en.json') as Record<string, string>;

const storedLine: StockStateInput = {
  locationType: 'storage',
  status: 'available',
  statusReason: null,
};

function stateOf(line: Partial<StockStateInput>): string {
  return classifyStockState(apparelStates.rules, { ...storedLine, ...line });
}

describe('apparel pack allocation policy and issued state', () => {
  it('MRI-T02 TC1 allocates oldest stock first by default', () => {
    const defaultPolicy = apparelPolicies.policies.find(
      (policy) => policy.id === apparelPolicies.defaultPolicyId,
    );
    expect(apparelPolicies.defaultPolicyId).toBe('apparel_default');
    expect(defaultPolicy?.order).toEqual(['first_in']);
  });

  it('MRI-T02 TC2 shows available stock on a production location as issued', () => {
    expect(stateOf({ locationType: 'production' })).toBe('issued');
    expect(stateOf({ locationType: 'storage' })).toBe('available');
    expect(stateOf({ locationType: 'receiving' })).toBe('received');
    expect(stateOf({ locationType: 'quality' })).toBe('quarantine');
  });

  it('MRI-T02 TC3 gives every new message key an English text', () => {
    const newKeys = [
      ...apparelStates.labels.map((label) => label.messageKey),
      ...apparelPolicies.policies.map((policy) => policy.messageKey),
    ];
    for (const key of newKeys) {
      expect(englishMessages[key]).toEqual(expect.any(String));
    }
    expect(englishMessages['pack.apparel.stockState.issued']).toBe('Issued to production');
  });
});
