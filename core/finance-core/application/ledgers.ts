import { permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { requireScopedRow, withScopedTransaction } from '@loomtiq/tenancy';
import { executeWrite, isUniqueViolation, type WriteCommand } from '@loomtiq/write';
import {
  createLedgerSchema,
  financeMessages,
  ledgerListQuerySchema,
  ledgerListSchema,
  ledgerSchema,
  setFinanceStatusSchema,
  updateLedgerSchema,
  type CreateLedgerInput,
  type LedgerData,
  type LedgerListData,
  type SetFinanceStatusInput,
  type UpdateLedgerInput,
} from '@loomtiq/contracts';
import { ledgerCodeLength, ledgerSerialWidth } from '../domain/code-rules';
import { ledgerEdit, ledgerSave } from '../domain/permissions';
import {
  findGroup,
  findLedger,
  insertLedger,
  listLedgers,
  updateLedger,
  type LedgerRecord,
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

const SAVE = permissionKey(ledgerSave);
const EDIT = permissionKey(ledgerEdit);

/** The subject where-used providers name for a general ledger or control account. */
export const ledgerSubject = { module: 'finance-core', entity: 'ledger' } as const;

export async function listLedgerRows(
  caller: FinanceCaller,
  query: unknown,
): Promise<LedgerListData> {
  const parsed = parseQuery(ledgerListQuerySchema, query);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const { rows, total } = await listLedgers(tx, parsed, pageOf(parsed));
    return ledgerListSchema.parse({
      rows: rows.map(toData),
      total,
      page: parsed.page,
      pageSize: parsed.pageSize,
    });
  });
}

export async function readLedger(caller: FinanceCaller, id: string): Promise<LedgerData> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) =>
    toData(requireScopedRow(UUID.test(id) ? await findLedger(tx, id) : null)),
  );
}

export async function createLedger(
  deps: FinanceWriteDeps,
  companyId: string,
  body: unknown,
): Promise<{ data: LedgerData }> {
  assertWriter(deps.auth);
  const result = await executeWrite(
    await writeCaller(deps),
    createCommand(companyArgument(companyId)),
    body,
  );
  return { data: ledgerSchema.parse(result.data) };
}

export async function updateLedgerName(
  deps: FinanceWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: LedgerData }> {
  assertWriter(deps.auth);
  const result = await executeWrite(await writeCaller(deps), updateCommand(id), body);
  return { data: ledgerSchema.parse(result.data) };
}

export async function setLedgerStatus(
  deps: FinanceWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: LedgerData }> {
  assertWriter(deps.auth);
  const deactivating = (body as { active?: unknown } | null)?.active === false;
  const result = await executeWrite(await writeCaller(deps), statusCommand(id, deactivating), body);
  return { data: ledgerSchema.parse(result.data) };
}

function createCommand(companyId: string): WriteCommand<CreateLedgerInput, LedgerRecord> {
  return {
    module: 'finance-core',
    entity: 'ledger',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createLedgerSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, input, stamp, scope }) => {
      assertCompanyInScope(scope, companyId);
      const group = await findGroup(tx, input.groupId);
      if (!group || group.companyId !== companyId) {
        throw invalid('groupId', financeMessages.groupNotFound);
      }
      if (!group.active) {
        throw invalid('groupId', financeMessages.groupInactive);
      }
      // The group number and a serial. One series per group and kind.
      const code = await nextCode(
        tx,
        stamp,
        companyId,
        {
          documentType: `finance-core.ledger.${input.kind}.${group.number}`,
          prefix: group.number,
          template: `{prefix}{seq:${ledgerSerialWidth[input.kind]}}`,
          maxLength: ledgerCodeLength[input.kind],
        },
        'groupId',
      );
      const id = uuidv7();
      try {
        await insertLedger(tx, {
          id,
          companyId: companyId,
          kind: input.kind,
          code,
          name: input.name,
          groupId: group.id,
          stamp,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw invalid('groupId', financeMessages.alreadyExists);
        }
        throw error;
      }
      const created = await findLedger(tx, id);
      if (!created) {
        throw new Error('The ledger was not visible after insert.');
      }
      return created;
    },
    auditedRows: (_session, record) => [
      {
        entity: 'ledger',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'kind', after: record.kind },
          { field: 'code', after: record.code },
          { field: 'name', after: record.name },
          { field: 'group_id', after: record.groupId },
        ],
      },
    ],
    toData,
  };
}

function updateCommand(id: string): WriteCommand<UpdateLedgerInput, LedgerRecord> {
  return {
    module: 'finance-core',
    entity: 'ledger',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateLedgerSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => (UUID.test(id) ? findLedger(tx, id) : Promise.resolve(null)),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      const written = await updateLedger(tx, existing, { name: input.name }, stamp);
      return written === 'conflict' ? 'conflict' : ((await findLedger(tx, id)) ?? 'conflict');
    },
    auditedRows: (session, record) => [
      {
        entity: 'ledger',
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
): WriteCommand<SetFinanceStatusInput, LedgerRecord> {
  return {
    module: 'finance-core',
    entity: 'ledger',
    permission: { kind: 'catalogue', key: EDIT },
    schema: setFinanceStatusSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => (UUID.test(id) ? findLedger(tx, id) : Promise.resolve(null)),
    ...(deactivating ? { whereUsed: ledgerSubject } : {}),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      if (input.active) {
        const group = await findGroup(tx, existing.groupId);
        if (group && !group.active) {
          throw invalid('active', financeMessages.groupInactiveForActivate);
        }
      }
      const written = await updateLedger(tx, existing, { active: input.active }, stamp);
      return written === 'conflict' ? 'conflict' : ((await findLedger(tx, id)) ?? 'conflict');
    },
    auditedRows: (session, record) => [
      {
        entity: 'ledger',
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

function toData(record: LedgerRecord): LedgerData {
  return {
    id: record.id,
    companyId: record.companyId,
    kind: record.kind,
    code: record.code,
    name: record.name,
    groupId: record.groupId,
    groupNumber: record.groupNumber,
    groupName: record.groupName,
    groupType: record.groupType,
    classification: record.classification,
    active: record.active,
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
