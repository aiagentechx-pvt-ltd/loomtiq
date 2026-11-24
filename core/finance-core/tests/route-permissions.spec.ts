import 'reflect-metadata';
import { IS_AUTHENTICATED, REQUIRED_PERMISSION } from '@loomtiq/auth';
import { FinanceCoreController } from '../api/finance-core.controller';

function metadata(key: symbol | string, method: string): unknown {
  const handler = (FinanceCoreController.prototype as unknown as Record<string, unknown>)[method];
  return Reflect.getMetadata(key, handler as object);
}

describe('finance core routes check their own action', () => {
  it.each([
    ['groupTypes', 'finance-core.account-group.view'],
    ['listGroups', 'finance-core.account-group.view'],
    ['nextNumber', 'finance-core.account-group.view'],
    ['readGroup', 'finance-core.account-group.view'],
    ['createGroup', 'finance-core.account-group.save'],
    ['updateGroup', 'finance-core.account-group.edit'],
    ['groupStatus', 'finance-core.account-group.edit'],
    ['listLedgers', 'finance-core.ledger.view'],
    ['readLedger', 'finance-core.ledger.view'],
    ['createLedger', 'finance-core.ledger.save'],
    ['updateLedger', 'finance-core.ledger.edit'],
    ['ledgerStatus', 'finance-core.ledger.edit'],
    ['listParties', 'finance-core.party.view'],
    ['readParty', 'finance-core.party.view'],
    ['createParty', 'finance-core.party.save'],
    ['updateParty', 'finance-core.party.edit'],
    ['partyStatus', 'finance-core.party.edit'],
  ])('%s requires %s', (method, key) => {
    expect(metadata(REQUIRED_PERMISSION, method)).toBe(key);
  });

  it.each(['ledgerLookup', 'partyLookup'])('%s needs sign-in only', (method) => {
    expect(metadata(REQUIRED_PERMISSION, method)).toBeUndefined();
    expect(metadata(IS_AUTHENTICATED, method)).toBe(true);
  });
});
