import {
  createInspectionRequestSchema,
  inspectionRequestResultSchema,
  inventoryCommandErrors,
  itemMasterMessages,
  masterPartyMessages,
  purchasingCommandErrors,
  type CreateInspectionRequestInput,
  type InspectionRequestResult,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import { allocate } from '@loomtiq/numbering';
import {
  isUniqueViolation,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type CommandDefinition,
  type AuditedRow,
  type CommandSession,
  type FieldError,
} from '@loomtiq/write';
import { requestSave } from '../domain/permissions';
import { insertInspectionRequest, type NewInspectionRequest } from '../infra/request-repository';
import type { NamedRecord, QualityPorts } from './ports';

export const INSPECTION_REQUEST_NUMBER_TYPE = 'inspection_request';
const REQUEST_STATE_AT_CREATION = 'ready';
const REQUEST_EXISTS_MESSAGE = 'An inspection request already exists for this document line.';

export interface CreateInspectionRequestFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly companyId: string;
  readonly ports: Pick<QualityPorts, 'lookupItems' | 'lookupSuppliers'>;
}

function refuse(fields: readonly FieldError[]): never {
  throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields,
  });
}

function activeProblem(
  found: NamedRecord | undefined,
  field: string,
  messages: { notFound: string; inactive: string },
): FieldError | null {
  if (!found) {
    return { field, message: messages.notFound };
  }
  return found.active ? null : { field, message: messages.inactive };
}

async function checkReferences(
  session: CommandSession<CreateInspectionRequestInput>,
  ports: CreateInspectionRequestFactoryInput['ports'],
): Promise<void> {
  const { input, tx } = session;
  const problems: FieldError[] = [];
  if (input.variantId !== null) {
    problems.push({ field: 'variantId', message: inventoryCommandErrors.notSupportedYet.message });
  }
  const items = await ports.lookupItems(tx, [input.itemId]);
  const itemProblem = activeProblem(items.get(input.itemId), 'itemId', {
    notFound: itemMasterMessages.itemNotFound,
    inactive: itemMasterMessages.itemInactive,
  });
  if (itemProblem) {
    problems.push(itemProblem);
  }
  if (input.supplierId !== null) {
    const suppliers = await ports.lookupSuppliers(tx, [input.supplierId]);
    const supplierProblem = activeProblem(suppliers.get(input.supplierId), 'supplierId', {
      notFound: masterPartyMessages.notFound,
      inactive: purchasingCommandErrors.supplierInactive.message,
    });
    if (supplierProblem) {
      problems.push(supplierProblem);
    }
  }
  if (problems.length > 0) {
    refuse(problems);
  }
}

function requestRow(
  input: CreateInspectionRequestInput,
  placement: { id: string; branchId: string; number: string },
): NewInspectionRequest {
  return {
    ...placement,
    kind: input.kind,
    source: input.source,
    sourceModule: input.sourceDocument?.module ?? null,
    sourceType: input.sourceDocument?.type ?? null,
    sourceId: input.sourceDocument?.id ?? null,
    sourceLineId: input.sourceDocument?.lineId ?? null,
    itemId: input.itemId,
    supplierId: input.supplierId,
    stockKeyId: input.stockKeyId,
    lotCode: input.lot.lotCode,
    lotValue: input.lot.quantity.value,
    lotUnit: input.lot.quantity.unit,
    dueDate: input.dueDate,
    priority: input.priority,
    state: REQUEST_STATE_AT_CREATION,
    previousRequestId: input.previousRequestId,
    note: input.note,
  };
}

function auditedRequest(row: NewInspectionRequest): AuditedRow {
  return {
    entity: 'inspection_request',
    entityId: row.id,
    action: 'insert',
    branchId: row.branchId,
    fields: [
      { field: 'number', after: row.number },
      { field: 'state', after: row.state },
      { field: 'item_id', after: row.itemId },
      { field: 'lot_code', after: row.lotCode },
    ],
  };
}

async function storeRequest(
  session: CommandSession<CreateInspectionRequestInput>,
  row: NewInspectionRequest,
): Promise<void> {
  try {
    await insertInspectionRequest(session.tx, session.stamp, row);
  } catch (error) {
    if (isUniqueViolation(error)) {
      refuse([{ field: 'sourceDocument', message: REQUEST_EXISTS_MESSAGE }]);
    }
    throw error;
  }
}

export function createInspectionRequestCommand(
  factory: CreateInspectionRequestFactoryInput,
): CommandDefinition<CreateInspectionRequestInput, InspectionRequestResult> {
  return {
    module: 'quality',
    name: 'create_inspection_request',
    permission: { kind: 'catalogue', key: permissionKey(requestSave) },
    schema: createInspectionRequestSchema,
    commandId: (input) => input.commandId,
    resultSchema: inspectionRequestResultSchema,
    handle: async (session) => {
      const { input, tx, stamp, scope } = session;
      if (!scope.branchIds.includes(factory.branchId)) {
        throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
      }
      await checkReferences(session, factory.ports);
      const { number } = await allocate(tx, {
        companyId: factory.companyId,
        documentType: INSPECTION_REQUEST_NUMBER_TYPE,
      });
      const row = requestRow(input, { id: uuidv7(), branchId: factory.branchId, number });
      await storeRequest(session, row);
      return {
        result: {
          commandId: input.commandId,
          requestId: row.id,
          version: stamp.version,
          state: REQUEST_STATE_AT_CREATION,
        },
        auditedRows: [auditedRequest(row)],
      };
    },
  };
}
