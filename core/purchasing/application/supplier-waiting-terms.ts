import { permissionKey } from '@loomtiq/auth';
import {
  purchasingCommandErrors,
  saveSupplierWaitingTermsSchema,
  supplierWaitingTermsResultSchema,
  type SaveSupplierWaitingTermsInput,
  type SupplierWaitingTermsResult,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { AuditedRow, CommandDefinition, WriteStamp } from '@loomtiq/write';
import { supplierTermsSave } from '../domain/permissions';
import { checkedWaitingRate } from '../domain/waiting-terms';
import {
  findSupplierWaitingTerms,
  insertSupplierWaitingTerms,
  updateSupplierWaitingTerms,
  type SupplierWaitingTermsRecord,
  type WaitingTermsValues,
} from '../infra/supplier-waiting-terms-repository';
import { assertBranchInScope, invalid, versionConflict } from './errors';
import type { PurchasingCommandOptions } from './options';

type TermsInput = SaveSupplierWaitingTermsInput;
type Outcome = { result: SupplierWaitingTermsResult; auditedRows: AuditedRow[] };

const ENTITY = 'supplier_waiting_terms';
const AUDITED_FIELDS = [
  ['free_minutes', 'freeMinutes'],
  ['rate_amount', 'rateAmount'],
  ['rate_currency', 'rateCurrency'],
] as const;
const termsExist = 'The supplier already has waiting terms. Read them and send their version.';
const termsMissing = 'The supplier has no waiting terms yet. Send no version for new terms.';

function valuesOf(input: TermsInput): WaitingTermsValues {
  try {
    const rate = checkedWaitingRate(input.ratePerHour);
    return {
      freeMinutes: input.freeMinutes,
      rateAmount: rate.amount,
      rateCurrency: rate.currency,
    };
  } catch (error) {
    if (error instanceof RangeError) {
      throw invalid('ratePerHour', error.message);
    }
    throw error;
  }
}

async function assertActiveSupplier(
  options: PurchasingCommandOptions,
  tx: AppDatabase,
  supplierId: string,
): Promise<void> {
  const suppliers = await options.ports.lookupSuppliers(tx, [supplierId]);
  if (suppliers.get(supplierId)?.active !== true) {
    throw invalid('supplierId', purchasingCommandErrors.supplierInactive.message);
  }
}

/** The stored rate in the form the audit row and the new value share, so only real changes differ. */
function storedValues(record: SupplierWaitingTermsRecord): WaitingTermsValues {
  const rate = checkedWaitingRate({ amount: record.rateAmount, currency: record.rateCurrency });
  return { freeMinutes: record.freeMinutes, rateAmount: rate.amount, rateCurrency: rate.currency };
}

function auditedTerms(
  row: { id: string; action: 'insert' | 'update'; branchId: string },
  change: { after: WaitingTermsValues; before?: WaitingTermsValues },
): AuditedRow {
  const { after, before } = change;
  return {
    entity: ENTITY,
    entityId: row.id,
    action: row.action,
    branchId: row.branchId,
    fields: AUDITED_FIELDS.map(([field, key]) =>
      before ? { field, before: before[key], after: after[key] } : { field, after: after[key] },
    ),
  };
}

async function createTerms(
  tx: AppDatabase,
  save: { input: TermsInput; target: { branchId: string; supplierId: string }; stamp: WriteStamp },
  values: WaitingTermsValues,
): Promise<Outcome> {
  const { input, target, stamp } = save;
  if (input.expectedVersion !== null) {
    throw invalid('expectedVersion', termsMissing);
  }
  const id = uuidv7();
  await insertSupplierWaitingTerms(tx, { id, target, values, stamp });
  return {
    result: { commandId: input.commandId, supplierId: input.supplierId, version: 1 },
    auditedRows: [
      auditedTerms({ id, action: 'insert', branchId: target.branchId }, { after: values }),
    ],
  };
}

async function changeTerms(
  tx: AppDatabase,
  save: {
    input: TermsInput;
    branchId: string;
    current: SupplierWaitingTermsRecord;
    stamp: WriteStamp;
  },
  values: WaitingTermsValues,
): Promise<Outcome> {
  const { input, branchId, current, stamp } = save;
  if (input.expectedVersion === null) {
    throw invalid('expectedVersion', termsExist);
  }
  if (current.version !== input.expectedVersion) {
    throw versionConflict(current);
  }
  if ((await updateSupplierWaitingTerms(tx, { current, values, stamp })) === 'conflict') {
    throw versionConflict(current);
  }
  return {
    result: {
      commandId: input.commandId,
      supplierId: input.supplierId,
      version: current.version + 1,
    },
    auditedRows: [
      auditedTerms(
        { id: current.id, action: 'update', branchId },
        { before: storedValues(current), after: values },
      ),
    ],
  };
}

export function saveSupplierWaitingTermsCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<TermsInput, SupplierWaitingTermsResult> {
  return {
    module: 'purchasing',
    name: 'save_supplier_waiting_terms',
    permission: { kind: 'catalogue', key: permissionKey(supplierTermsSave) },
    schema: saveSupplierWaitingTermsSchema,
    commandId: (input) => input.commandId,
    resultSchema: supplierWaitingTermsResultSchema,
    handle: async ({ tx, input, scope, stamp }) => {
      assertBranchInScope(scope, options.branchId);
      await assertActiveSupplier(options, tx, input.supplierId);
      const values = valuesOf(input);
      const target = { branchId: options.branchId, supplierId: input.supplierId };
      const current = await findSupplierWaitingTerms(tx, target);
      return current === null
        ? createTerms(tx, { input, target, stamp }, values)
        : changeTerms(tx, { input, branchId: options.branchId, current, stamp }, values);
    },
  };
}
