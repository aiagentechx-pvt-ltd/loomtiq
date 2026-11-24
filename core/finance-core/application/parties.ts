import { permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { requireScopedRow, withScopedTransaction } from '@loomtiq/tenancy';
import { executeWrite, isUniqueViolation, type WriteCommand } from '@loomtiq/write';
import {
  createPartySchema,
  financeMessages,
  partyListQuerySchema,
  partyListSchema,
  partySchema,
  setFinanceStatusSchema,
  updatePartySchema,
  type CreatePartyInput,
  type PartyData,
  type PartyListData,
  type SetFinanceStatusInput,
  type UpdatePartyInput,
} from '@loomtiq/contracts';
import {
  partyCodePrefix,
  partyControlClassifications,
  partySerialWidth,
} from '../domain/code-rules';
import { partyEdit, partySave } from '../domain/permissions';
import {
  findLedger,
  findParty,
  insertParty,
  listParties,
  updateParty,
  type PartyRecord,
} from '../infra/repository';
import {
  assertCompanyInScope,
  companyArgument,
  assertWriter,
  invalid,
  nextCode,
  pageOf,
  parseQuery,
  UUID,
  writeCaller,
  type FinanceCaller,
  type FinanceWriteDeps,
} from './shared';

const SAVE = permissionKey(partySave);
const EDIT = permissionKey(partyEdit);

/** The subject where-used providers name for a creditor, debtor or associate. */
export const partySubject = { module: 'finance-core', entity: 'party' } as const;

export async function listPartyRows(caller: FinanceCaller, query: unknown): Promise<PartyListData> {
  const parsed = parseQuery(partyListQuerySchema, query);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const { rows, total } = await listParties(tx, parsed, pageOf(parsed));
    return partyListSchema.parse({
      rows: rows.map(toData),
      total,
      page: parsed.page,
      pageSize: parsed.pageSize,
    });
  });
}

export async function readParty(caller: FinanceCaller, id: string): Promise<PartyData> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) =>
    toData(requireScopedRow(UUID.test(id) ? await findParty(tx, id) : null)),
  );
}

export async function createParty(
  deps: FinanceWriteDeps,
  companyId: string,
  body: unknown,
): Promise<{ data: PartyData }> {
  assertWriter(deps.auth);
  const result = await executeWrite(
    await writeCaller(deps),
    createCommand(companyArgument(companyId)),
    body,
  );
  return { data: partySchema.parse(result.data) };
}

export async function updatePartyName(
  deps: FinanceWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: PartyData }> {
  assertWriter(deps.auth);
  const result = await executeWrite(await writeCaller(deps), updateCommand(id), body);
  return { data: partySchema.parse(result.data) };
}

export async function setPartyStatus(
  deps: FinanceWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: PartyData }> {
  assertWriter(deps.auth);
  const deactivating = (body as { active?: unknown } | null)?.active === false;
  const result = await executeWrite(await writeCaller(deps), statusCommand(id, deactivating), body);
  return { data: partySchema.parse(result.data) };
}

function createCommand(companyId: string): WriteCommand<CreatePartyInput, PartyRecord> {
  return {
    module: 'finance-core',
    entity: 'party',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createPartySchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, input, stamp, scope }) => {
      assertCompanyInScope(scope, companyId);
      const control = await findLedger(tx, input.controlAccountId);
      if (
        !control ||
        control.companyId !== companyId ||
        control.kind !== 'control' ||
        !control.active
      ) {
        throw invalid('controlAccountId', financeMessages.controlAccountNotFound);
      }
      if (!partyControlClassifications[input.partyType].includes(control.classification)) {
        throw invalid('controlAccountId', financeMessages.controlAccountClass);
      }
      // A letter and six digits, one series per type.
      const prefix = partyCodePrefix[input.partyType];
      const code = await nextCode(
        tx,
        stamp,
        companyId,
        {
          documentType: `finance-core.party.${input.partyType}`,
          prefix,
          template: `{prefix}{seq:${partySerialWidth}}`,
          maxLength: prefix.length + partySerialWidth,
        },
        'partyType',
      );
      const id = uuidv7();
      try {
        await insertParty(tx, {
          id,
          companyId: companyId,
          partyType: input.partyType,
          code,
          name: input.name,
          controlAccountId: control.id,
          stamp,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw invalid('partyType', financeMessages.alreadyExists);
        }
        throw error;
      }
      const created = await findParty(tx, id);
      if (!created) {
        throw new Error('The party was not visible after insert.');
      }
      return created;
    },
    auditedRows: (_session, record) => [
      {
        entity: 'party',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'party_type', after: record.partyType },
          { field: 'code', after: record.code },
          { field: 'name', after: record.name },
          { field: 'control_account_id', after: record.controlAccountId },
        ],
      },
    ],
    toData,
  };
}

function updateCommand(id: string): WriteCommand<UpdatePartyInput, PartyRecord> {
  return {
    module: 'finance-core',
    entity: 'party',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updatePartySchema,
    expectedVersion: (input) => input.version,
    load: (tx) => (UUID.test(id) ? findParty(tx, id) : Promise.resolve(null)),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      const written = await updateParty(tx, existing, { name: input.name }, stamp);
      return written === 'conflict' ? 'conflict' : ((await findParty(tx, id)) ?? 'conflict');
    },
    auditedRows: (session, record) => [
      {
        entity: 'party',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [{ field: 'name', before: session.existing?.name ?? null, after: record.name }],
      },
    ],
    toData,
  };
}

function statusCommand(
  id: string,
  deactivating: boolean,
): WriteCommand<SetFinanceStatusInput, PartyRecord> {
  return {
    module: 'finance-core',
    entity: 'party',
    permission: { kind: 'catalogue', key: EDIT },
    schema: setFinanceStatusSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => (UUID.test(id) ? findParty(tx, id) : Promise.resolve(null)),
    ...(deactivating ? { whereUsed: partySubject } : {}),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      if (input.active) {
        const control = await findLedger(tx, existing.controlAccountId);
        if (control && !control.active) {
          throw invalid('active', financeMessages.controlInactiveForActivate);
        }
      }
      const written = await updateParty(tx, existing, { active: input.active }, stamp);
      return written === 'conflict' ? 'conflict' : ((await findParty(tx, id)) ?? 'conflict');
    },
    auditedRows: (session, record) => [
      {
        entity: 'party',
        entityId: record.id,
        action: 'update',
        branchId: null,
        fields: [
          { field: 'active', before: session.existing?.active ?? null, after: record.active },
        ],
      },
    ],
    toData,
  };
}

function toData(record: PartyRecord): PartyData {
  return {
    id: record.id,
    companyId: record.companyId,
    partyType: record.partyType,
    code: record.code,
    name: record.name,
    controlAccountId: record.controlAccountId,
    controlAccountCode: record.controlAccountCode,
    controlAccountName: record.controlAccountName,
    active: record.active,
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
