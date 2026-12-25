import {
  createInspectionRequestSchema,
  inspectionRequestResultSchema,
  itemMasterMessages,
  masterPartyMessages,
  purchasingCommandErrors,
  qualityStockKeyErrors,
  type CreateInspectionRequestInput,
  type InspectionRequestResult,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import { AuthError, AuthErrorCode, permissionKey } from '@loomtiq/auth';
import { allocate } from '@loomtiq/numbering';
import {
  isUniqueViolationOn,
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type CommandDefinition,
  type AuditedRow,
  type CommandSession,
  type FieldError,
} from '@loomtiq/write';
import { requestSave } from '../domain/permissions';
import { findOpenRequestNumberOnKeys } from '../infra/disposition-repository';
import {
  INSPECTION_REQUEST_NUMBER_INDEX,
  INSPECTION_REQUEST_SOURCE_LINE_INDEX,
  insertInspectionRequest,
  type NewInspectionRequest,
} from '../infra/request-repository';
import { PRODUCTION_OUTPUT_SOURCE } from '../infra/schema';
import {
  insertRequestStockKeys,
  type RequestStockKey,
} from '../infra/request-stock-key-repository';
import { DecisionRefusal } from './decision-refusal';
import { NumberTakenRefusal } from './number-taken-refusal';
import type { NamedRecord, QualityPorts } from './ports';

export const INSPECTION_REQUEST_NUMBER_TYPE = 'inspection_request';
const QUALITY_LOCATION_TYPE = 'quality';
const VARIANT_NOT_FOUND_MESSAGE = 'The item has no such variant.';
const VARIANT_INACTIVE_MESSAGE = 'The variant is inactive. Choose an active one.';
const REQUEST_EXISTS_MESSAGE = 'An inspection request already exists for this document line.';

export interface CreateInspectionRequestFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly companyId: string;
  readonly ports: Pick<
    QualityPorts,
    | 'lookupItems'
    | 'lookupSuppliers'
    | 'lookupVariants'
    | 'lookupStockLocationType'
    | 'lookupStockPlaces'
    | 'inspectionRequested'
  >;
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

async function variantProblem(
  tx: AppDatabase,
  { lookupVariants }: CreateInspectionRequestFactoryInput['ports'],
  named: { itemId: string; variantId: string },
): Promise<FieldError | null> {
  if (!lookupVariants) {
    throw new Error(
      'Creating a request for a variant needs the lookupVariants port, and the host did not wire it.',
    );
  }
  const variant = (await lookupVariants(tx, [named.variantId])).get(named.variantId);
  if (variant?.itemId !== named.itemId) {
    return { field: 'variantId', message: VARIANT_NOT_FOUND_MESSAGE };
  }
  return variant.active ? null : { field: 'variantId', message: VARIANT_INACTIVE_MESSAGE };
}

async function checkReferences(
  session: CommandSession<CreateInspectionRequestInput>,
  ports: CreateInspectionRequestFactoryInput['ports'],
): Promise<void> {
  const { input, tx } = session;
  const problems: FieldError[] = [];
  const items = await ports.lookupItems(tx, [input.itemId]);
  const itemProblem = activeProblem(items.get(input.itemId), 'itemId', {
    notFound: itemMasterMessages.itemNotFound,
    inactive: itemMasterMessages.itemInactive,
  });
  if (itemProblem) {
    problems.push(itemProblem);
  }
  if (input.variantId !== null) {
    const problem = await variantProblem(tx, ports, {
      itemId: input.itemId,
      variantId: input.variantId,
    });
    if (problem) {
      problems.push(problem);
    }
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

/** The stock keys of a unit-request, sorted by stock key id. */
function stockKeyRows(input: CreateInspectionRequestInput): RequestStockKey[] {
  return input.stockKeys
    .map((key) => ({
      stockKeyId: key.stockKeyId,
      handlingUnitCode: key.handlingUnitCode,
      quantityValue: key.quantity.value,
      quantityUnit: key.quantity.unit,
      lotCode: key.lotCode ?? null,
    }))
    .sort((left, right) => (left.stockKeyId < right.stockKeyId ? -1 : 1));
}

/** Refuses a unit-request whose keys do not add up exactly to the lot. Runs before the number is allocated. */
function checkStockKeysAddUp(input: CreateInspectionRequestInput): void {
  if (input.stockKeys.length === 0) {
    return;
  }
  const total = input.stockKeys.reduce((sum, key) => addDecimal(sum, key.quantity.value), '0');
  if (compareDecimal(total, input.lot.quantity.value) !== 0) {
    refuse([{ field: 'stockKeys', message: qualityStockKeyErrors.doNotAddUp.message }]);
  }
}

/**
 * Refuses a request without a source document, or from production output, on stock that an open
 * request already holds: its release would free stock that the other request's result keeps on hold.
 * Receipts of one item into one place share a stock key, so a receipt's request is never refused here.
 *
 * Call it after `allocate`: the number series row stays locked until the commit, so of two creates
 * at once the second waits there, and then reads the request of the first.
 */
async function refuseStockUnderInspection(
  { input, tx }: CommandSession<CreateInspectionRequestInput>,
  branchId: string,
): Promise<void> {
  if (input.sourceDocument !== null && input.source !== PRODUCTION_OUTPUT_SOURCE) {
    return;
  }
  const stockKeyIds =
    input.stockKeyId === null ? input.stockKeys.map((key) => key.stockKeyId) : [input.stockKeyId];
  const openRequestNumber = await findOpenRequestNumberOnKeys(tx, { branchId, stockKeyIds });
  if (openRequestNumber !== null) {
    const field = input.stockKeyId === null ? 'stockKeys' : 'stockKeyId';
    throw new DecisionRefusal(qualityStockKeyErrors.underInspection, field, [openRequestNumber]);
  }
}

/** Ready only when every key sits in a quality location; a key inventory does not know does not. */
async function startingStateOfKeys(
  session: CommandSession<CreateInspectionRequestInput>,
  ports: CreateInspectionRequestFactoryInput['ports'],
): Promise<'ready' | 'requested'> {
  const { lookupStockPlaces } = ports;
  if (!lookupStockPlaces) {
    throw new Error(
      'Creating a request from handling units needs the lookupStockPlaces port, and the host did not wire it.',
    );
  }
  const stockKeyIds = session.input.stockKeys.map((key) => key.stockKeyId);
  const places = await lookupStockPlaces(session.tx, stockKeyIds);
  const allInQualityPlaces = stockKeyIds.every(
    (stockKeyId) => places.get(stockKeyId)?.locationType === QUALITY_LOCATION_TYPE,
  );
  return allInQualityPlaces ? 'ready' : 'requested';
}

/** Ready when the stock already sits in a quality location, or when there is no stock to wait for. */
async function startingState(
  session: CommandSession<CreateInspectionRequestInput>,
  ports: CreateInspectionRequestFactoryInput['ports'],
): Promise<'ready' | 'requested'> {
  const { input, tx } = session;
  if (input.stockKeys.length > 0) {
    return startingStateOfKeys(session, ports);
  }
  if (input.stockKeyId === null) {
    return 'ready';
  }
  const locationType = await ports.lookupStockLocationType(tx, input.stockKeyId);
  return locationType === QUALITY_LOCATION_TYPE ? 'ready' : 'requested';
}

function requestRow(
  input: CreateInspectionRequestInput,
  placement: { id: string; branchId: string; number: string; state: string },
): NewInspectionRequest {
  return {
    id: placement.id,
    branchId: placement.branchId,
    number: placement.number,
    kind: input.kind,
    source: input.source,
    sourceModule: input.sourceDocument?.module ?? null,
    sourceType: input.sourceDocument?.type ?? null,
    sourceId: input.sourceDocument?.id ?? null,
    sourceLineId: input.sourceDocument?.lineId ?? null,
    itemId: input.itemId,
    variantId: input.variantId,
    supplierId: input.supplierId,
    stockKeyId: input.stockKeyId,
    lotCode: input.lot.lotCode,
    lotValue: input.lot.quantity.value,
    lotUnit: input.lot.quantity.unit,
    dueDate: input.dueDate,
    priority: input.priority,
    state: placement.state,
    previousRequestId: input.previousRequestId,
    note: input.note,
  };
}

function auditedRequest(row: NewInspectionRequest, stockKeyCount: number): AuditedRow {
  const variantFields = row.variantId ? [{ field: 'variant_id', after: row.variantId }] : [];
  const stockKeyFields =
    stockKeyCount > 0 ? [{ field: 'stock_key_count', after: String(stockKeyCount) }] : [];
  return {
    entity: 'inspection_request',
    entityId: row.id,
    action: 'insert',
    branchId: row.branchId,
    fields: [
      { field: 'number', after: row.number },
      { field: 'state', after: row.state },
      { field: 'item_id', after: row.itemId },
      ...variantFields,
      { field: 'lot_code', after: row.lotCode },
      ...stockKeyFields,
    ],
  };
}

async function storeRequest(
  session: CommandSession<CreateInspectionRequestInput>,
  row: NewInspectionRequest,
  keys: readonly RequestStockKey[],
): Promise<void> {
  try {
    await insertInspectionRequest(session.tx, session.stamp, row);
  } catch (error) {
    if (isUniqueViolationOn(error, INSPECTION_REQUEST_NUMBER_INDEX)) {
      throw new NumberTakenRefusal(`${INSPECTION_REQUEST_NUMBER_TYPE} ${row.number}`);
    }
    if (isUniqueViolationOn(error, INSPECTION_REQUEST_SOURCE_LINE_INDEX)) {
      refuse([{ field: 'sourceDocument', message: REQUEST_EXISTS_MESSAGE }]);
    }
    throw error;
  }
  await insertRequestStockKeys(session.tx, session.stamp, {
    requestId: row.id,
    branchId: row.branchId,
    keys,
  });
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
      checkStockKeysAddUp(input);
      const state = await startingState(session, factory.ports);
      const { number } = await allocate(tx, {
        companyId: factory.companyId,
        documentType: INSPECTION_REQUEST_NUMBER_TYPE,
      });
      await refuseStockUnderInspection(session, factory.branchId);
      const row = requestRow(input, { id: uuidv7(), branchId: factory.branchId, number, state });
      await storeRequest(session, row, stockKeyRows(input));
      const tell = factory.ports.inspectionRequested;
      if (tell) {
        session.afterCommit?.(() =>
          tell({ tenantId: stamp.tenantId, branchId: factory.branchId, requestId: row.id, number }),
        );
      }
      return {
        result: {
          commandId: input.commandId,
          requestId: row.id,
          version: stamp.version,
          state,
        },
        auditedRows: [auditedRequest(row, input.stockKeys.length)],
      };
    },
  };
}
