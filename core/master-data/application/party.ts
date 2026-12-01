import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  createMasterPartySchema,
  masterPartyMessages,
  masterPartySchema,
  type CreateMasterPartyInput,
  type MasterPartyData,
} from '@loomtiq/contracts';
import { executeWrite, type WriteCommand } from '@loomtiq/write';
import { partySave } from '../domain/permissions';
import { findParty, insertParty, type PartyRecord } from '../infra/party-repository';
import { assertCorporate, writeCaller, type MasterDataWriteDeps } from './deps';
import { toPartyData } from './map';

const SAVE = permissionKey(partySave);

export async function createParty(
  deps: MasterDataWriteDeps,
  body: unknown,
): Promise<Record<'data', MasterPartyData>> {
  assertCorporate(deps.auth, SAVE);
  const result = await executeWrite(await writeCaller(deps), createPartyCommand(), body);
  return { ['data']: masterPartySchema.parse(result['data']) };
}

async function rereadParty(tx: AppDatabase, id: string): Promise<PartyRecord> {
  const saved = await findParty(tx, id);
  if (!saved) {
    throw new Error('The party was not visible after the write.');
  }
  return saved;
}

function createPartyCommand(): WriteCommand<CreateMasterPartyInput, PartyRecord> {
  return {
    module: 'master-data',
    entity: 'party',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createMasterPartySchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    uniqueField: { field: 'code', message: masterPartyMessages.codeTaken },
    write: async ({ tx, input, stamp }) => {
      const id = uuidv7();
      await insertParty(tx, { id, code: input.code, name: input.name, role: input.role, stamp });
      return rereadParty(tx, id);
    },
    auditedRows: (_session, record) => [
      {
        entity: 'party',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'code', after: record.code },
          { field: 'name', after: record.name },
          { field: 'role', after: record.role },
          { field: 'active', after: record.active },
        ],
      },
    ],
    toData: (record) => toPartyData(record),
  };
}
