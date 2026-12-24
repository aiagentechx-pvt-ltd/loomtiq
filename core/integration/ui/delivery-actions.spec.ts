import { describe, expect, it } from 'vitest';
import { integrationOperationLimits } from '@loomtiq/contracts';
import { pickHintOf } from './delivery-actions';

describe('picked documents', () => {
  it('#505 TC1 a retry takes at most as many documents as the contract allows', () => {
    const { retryIdsMax } = integrationOperationLimits;

    expect(pickHintOf(retryIdsMax)).toBe('pickOne');
    expect(pickHintOf(retryIdsMax + 1)).toBe('tooMany');
  });
});
