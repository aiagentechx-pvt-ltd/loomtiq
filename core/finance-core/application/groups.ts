import { permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { requireScopedRow, withScopedTransaction } from '@loomtiq/tenancy';
import { executeWrite, isUniqueViolation, type WriteCommand } from '@loomtiq/write';
import {
  accountGroupListQuerySchema,
  accountGroupListSchema,
  accountGroupSchema,
  accountGroupTypes,
  accountGroupTypesSchema,
  createAccountGroupSchema,
  financeMessages,
  groupClassifications,
  nextGroupNumberQuerySchema,
  nextGroupNumberSchema,
  setFinanceStatusSchema,
  updateAccountGroupSchema,
  type AccountGroupData,
  type AccountGroupListData,
  type AccountGroupTypesData,
  type CreateAccountGroupInput,
  type NextGroupNumberData,
  type SetFinanceStatusInput,
  type UpdateAccountGroupInput,
} from '@loomtiq/contracts';
import {
  classificationNatureOf,
  groupTypeClassification,
  groupTypeFits,
  sitsUnder,
  suggestNextGroupNumber,
} from '../domain/code-rules';
import { accountGroupEdit, accountGroupSave } from '../domain/permissions';
import {
  findGroup,
  groupNumbersOf,
  insertGroup,
  listGroups,
  updateGroup,
  type GroupRecord,
} from '../infra/repository';
import {
  assertCompanyInScope,
  companyArgument,
  assertWriter,
  invalid,
  pageOf,
  parseQuery,
  UUID,
  writeCaller,
  type FinanceCaller,
  type FinanceWriteDeps,
} from './shared';

const SAVE = permissionKey(accountGroupSave);
const EDIT = permissionKey(accountGroupEdit);

/** The subject where-used providers name for an account group. */
export const groupSubject = { module: 'finance-core', entity: 'account_group' } as const;

export function readGroupTypes(): AccountGroupTypesData {
  return accountGroupTypesSchema.parse({
    classifications: groupClassifications.map((digit) => ({
      digit,
      nature: classificationNatureOf[digit],
    })),
    types: accountGroupTypes.map((code) => ({
      code,
      classification: groupTypeClassification[code],
    })),
  });
}

export async function listAccountGroups(
  caller: FinanceCaller,
  query: unknown,
): Promise<AccountGroupListData> {
  const parsed = parseQuery(accountGroupListQuerySchema, query);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const { rows, total } = await listGroups(tx, parsed, pageOf(parsed));
    return accountGroupListSchema.parse({
      rows: rows.map(toData),
      total,
      page: parsed.page,
      pageSize: parsed.pageSize,
    });
  });
}

export async function readAccountGroup(
  caller: FinanceCaller,
  id: string,
): Promise<AccountGroupData> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) =>
    toData(requireScopedRow(UUID.test(id) ? await findGroup(tx, id) : null)),
  );
}

export async function readNextGroupNumber(
  caller: FinanceCaller,
  query: unknown,
): Promise<NextGroupNumberData> {
  const parsed = parseQuery(nextGroupNumberQuerySchema, query);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const parent = parsed.parentId ? await findGroup(tx, parsed.parentId) : null;
    if (parsed.parentId && (!parent || parent.companyId !== parsed.companyId)) {
      throw invalid('parentId', financeMessages.parentNotFound);
    }
    const taken = await groupNumbersOf(tx, parsed.companyId, parsed.classification);
    return nextGroupNumberSchema.parse({
      number: suggestNextGroupNumber(parsed.classification, parent?.number ?? null, taken),
    });
  });
}

export async function createAccountGroup(
  deps: FinanceWriteDeps,
  companyId: string,
  body: unknown,
): Promise<{ data: AccountGroupData }> {
  assertWriter(deps.auth);
  const result = await executeWrite(
    await writeCaller(deps),
    createCommand(companyArgument(companyId)),
    body,
  );
  return { data: accountGroupSchema.parse(result.data) };
}

export async function updateAccountGroup(
  deps: FinanceWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: AccountGroupData }> {
  assertWriter(deps.auth);
  const result = await executeWrite(await writeCaller(deps), updateCommand(id), body);
  return { data: accountGroupSchema.parse(result.data) };
}

/** Making a group inactive runs the where-used providers; making it active does not. */
export async function setAccountGroupStatus(
  deps: FinanceWriteDeps,
  id: string,
  body: unknown,
): Promise<{ data: AccountGroupData }> {
  assertWriter(deps.auth);
  const deactivating = (body as { active?: unknown } | null)?.active === false;
  const result = await executeWrite(await writeCaller(deps), statusCommand(id, deactivating), body);
  return { data: accountGroupSchema.parse(result.data) };
}

function createCommand(companyId: string): WriteCommand<CreateAccountGroupInput, GroupRecord> {
  return {
    module: 'finance-core',
    entity: 'account_group',
    permission: { kind: 'catalogue', key: SAVE },
    schema: createAccountGroupSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async ({ tx, input, stamp, scope }) => {
      assertCompanyInScope(scope, companyId);
      const classification = groupClassifications.find((digit) => digit === input.number[0]);
      if (!classification || !groupTypeFits(input.groupType, classification)) {
        throw invalid('groupType', financeMessages.groupTypeMismatch);
      }
      if (input.parentId) {
        const parent = await findGroup(tx, input.parentId);
        if (!parent || parent.companyId !== companyId) {
          throw invalid('parentId', financeMessages.parentNotFound);
        }
        if (!parent.active) {
          throw invalid('parentId', financeMessages.parentInactive);
        }
        if (!sitsUnder(parent.number, input.number)) {
          throw invalid('number', financeMessages.notUnderParent);
        }
      }
      const id = uuidv7();
      try {
        await insertGroup(tx, {
          id,
          companyId: companyId,
          number: input.number,
          name: input.name,
          classification,
          groupType: input.groupType,
          parentId: input.parentId,
          stamp,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw invalid('number', financeMessages.alreadyExists);
        }
        throw error;
      }
      const created = await findGroup(tx, id);
      if (!created) {
        throw new Error('The account group was not visible after insert.');
      }
      return created;
    },
    auditedRows: (_session, record) => [
      {
        entity: 'account_group',
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          { field: 'number', after: record.number },
          { field: 'name', after: record.name },
          { field: 'group_type', after: record.groupType },
          { field: 'parent_id', after: record.parentId },
        ],
      },
    ],
    toData,
  };
}

function updateCommand(id: string): WriteCommand<UpdateAccountGroupInput, GroupRecord> {
  return {
    module: 'finance-core',
    entity: 'account_group',
    permission: { kind: 'catalogue', key: EDIT },
    schema: updateAccountGroupSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => (UUID.test(id) ? findGroup(tx, id) : Promise.resolve(null)),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      const written = await updateGroup(tx, existing, { name: input.name }, stamp);
      return written === 'conflict' ? 'conflict' : ((await findGroup(tx, id)) ?? 'conflict');
    },
    auditedRows: (session, record) => [
      {
        entity: 'account_group',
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
): WriteCommand<SetFinanceStatusInput, GroupRecord> {
  return {
    module: 'finance-core',
    entity: 'account_group',
    permission: { kind: 'catalogue', key: EDIT },
    schema: setFinanceStatusSchema,
    expectedVersion: (input) => input.version,
    load: (tx) => (UUID.test(id) ? findGroup(tx, id) : Promise.resolve(null)),
    ...(deactivating ? { whereUsed: groupSubject } : {}),
    write: async ({ tx, input, existing, stamp }) => {
      if (!existing) {
        return 'conflict';
      }
      if (input.active && existing.parentId) {
        const parent = await findGroup(tx, existing.parentId);
        if (parent && !parent.active) {
          throw invalid('active', financeMessages.parentInactive);
        }
      }
      const written = await updateGroup(tx, existing, { active: input.active }, stamp);
      return written === 'conflict' ? 'conflict' : ((await findGroup(tx, id)) ?? 'conflict');
    },
    auditedRows: (session, record) => [
      {
        entity: 'account_group',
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

function toData(record: GroupRecord): AccountGroupData {
  return {
    id: record.id,
    companyId: record.companyId,
    number: record.number,
    name: record.name,
    classification: record.classification,
    groupType: record.groupType,
    parentId: record.parentId,
    active: record.active,
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
