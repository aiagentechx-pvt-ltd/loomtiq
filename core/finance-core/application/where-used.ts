import type { WhereUsedProvider } from '@loomtiq/write';
import { activeChildGroups, activeLedgersInGroup, activePartiesUnder } from '../infra/repository';
import { groupSubject } from './groups';
import { ledgerSubject } from './ledgers';

/**
 * What in this module blocks a status change to inactive. A group with active child groups or
 * active ledgers, and a control account with active parties, cannot be made inactive. Other
 * modules (warehouse owner, item type posting, vendor contracts) register their own providers for
 * `finance-core.ledger` and `finance-core.party`. The api host registers these.
 */
export const financeCoreWhereUsedProviders: readonly WhereUsedProvider[] = [
  {
    id: 'finance-core.group-children',
    module: 'finance-core',
    subjects: [groupSubject],
    severity: 'block',
    async lookup({ tx, subject, sampleLimit }) {
      const found = await activeChildGroups(tx, subject.id, sampleLimit);
      return {
        ...found,
        message: `${found.count} active account group${found.count === 1 ? '' : 's'} under it`,
      };
    },
  },
  {
    id: 'finance-core.group-ledgers',
    module: 'finance-core',
    subjects: [groupSubject],
    severity: 'block',
    async lookup({ tx, subject, sampleLimit }) {
      const found = await activeLedgersInGroup(tx, subject.id, sampleLimit);
      return {
        ...found,
        message: `${found.count} active ledger${found.count === 1 ? '' : 's'} in it`,
      };
    },
  },
  {
    id: 'finance-core.control-account-parties',
    module: 'finance-core',
    subjects: [ledgerSubject],
    severity: 'block',
    async lookup({ tx, subject, sampleLimit }) {
      const found = await activePartiesUnder(tx, subject.id, sampleLimit);
      return {
        ...found,
        message: `${found.count} active part${found.count === 1 ? 'y' : 'ies'} under it`,
      };
    },
  },
];
