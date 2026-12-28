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
  findRequestToFollow,
  insertInspectionRequest,
  type NewInspectionRequest,
} from '../infra/request-repository';
import { asksForFurtherUnits } from '../infra/round-queries';
import { PRODUCTION_OUTPUT_SOURCE } from '../infra/schema';
import {
  insertRequestStockKeys,
  type RequestStockKey,
} from '../infra/request-stock-key-repository';
import { DecisionRefusal } from './decision-refusal';
import { NumberTakenRefusal } from './number-taken-refusal';
import type { NamedRecord, QualityPorts } from './ports';

export const DECIDED_STATE = 'decided';
export const INSPECTION_REQUEST_NUMBER_TYPE = 'inspection_request';
const QUALITY_LOCATION_TYPE = 'quality';
const VARIANT_NOT_FOUND_MESSAGE = 'The item has no such variant.';
const VARIANT_INACTIVE_MESSAGE = 'The variant is inactive. Choose an active one.';
const REQUEST_EXISTS_MESSAGE = 'An inspection request already exists for this document line.';
const FURTHER_ROUND_MESSAGE =
  'Only the decision to inspect more units makes the request that follows it.';
const PREVIOUS_NOT_FOUND_MESSAGE = 'The branch has no such request to follow.';
const PREVIOUS_NOT_DECIDED_MESSAGE = 'Only a decided request can be followed.';
const LINE_WITH_PREVIOUS_MESSAGE = 'A request with a source line cannot name a request it follows.';

/** Where a new request is stored, and what the host wires for it. */
export interface NewRequestFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly companyId: string;
  readonly ports: Pick<
    QualityPorts,
    'lookupStockLocationType' | 'lookupStockPlaces' | 'inspectionRequested'
  >;
}

export interface CreateInspectionRequestFactoryInput extends NewRequestFactoryInput {
  readonly ports: NewRequestFactoryInput['ports'] &
    Pick<QualityPorts, 'lookupItems' | 'lookupSuppliers' | 'lookupVariants'>;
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
 * Refuses a source line on a request that names the one it follows: only the decision that asks for
 * a further inspection makes such a request, and the key of source lines leaves it out.
 */
function refuseLineWithPrevious({
  sourceDocument,
  previousRequestId,
}: CreateInspectionRequestInput) {
  if (sourceDocument?.lineId && previousRequestId !== null) {
    refuse([{ field: 'previousRequestId', message: LINE_WITH_PREVIOUS_MESSAGE }]);
  }
}

/**
 * Refuses to follow a request that the branch does not have or that is not decided yet: its decision
 * may still ask for further units, and that would turn this request into a further round of it.
 * Refuses one decided `inspect_more` too: such a follow-up is judged together with the lot before
 * it, so only the decision itself makes it, for the same stock.
 */
async function refuseUnfollowable(
  tx: AppDatabase,
  { requestId, branchId }: { requestId: string; branchId: string },
) {
  const previous = await findRequestToFollow(tx, { requestId, branchId });
  if (!previous) {
    refuse([{ field: 'previousRequestId', message: PREVIOUS_NOT_FOUND_MESSAGE }]);
  }
  if (previous.state !== DECIDED_STATE) {
    refuse([{ field: 'previousRequestId', message: PREVIOUS_NOT_DECIDED_MESSAGE }]);
  }
  if (await asksForFurtherUnits(tx, requestId)) {
    refuse([{ field: 'previousRequestId', message: FURTHER_ROUND_MESSAGE }]);
  }
}

/** A request before it has an id, a number and a state. */
type RequestContent = Omit<NewInspectionRequest, 'id' | 'branchId' | 'number' | 'state'>;

interface RequestToStore {
  readonly content: RequestContent;
  /** Sorted by stock key id; empty for a request that names one stock key, or none. */
  readonly stockKeys: readonly RequestStockKey[];
}

type NewRequestSession = Pick<CommandSession<unknown>, 'tx' | 'stamp' | 'afterCommit'>;

/**
 * Refuses a request without a source document, or from production output, on stock that an open
 * request already holds: its release would free stock that the other request's result keeps on hold.
 * Receipts of one item into one place share a stock key, so a receipt's request is never refused here.
 *
 * Call it after `allocate`: the number series row stays locked until the commit, so of two creates
 * at once the second waits there, and then reads the request of the first.
 */
async function refuseStockUnderInspection(
  tx: AppDatabase,
  branchId: string,
  { content, stockKeys }: RequestToStore,
): Promise<void> {
  if (content.sourceId && content.source !== PRODUCTION_OUTPUT_SOURCE) {
    return;
  }
  const { stockKeyId } = content;
  const stockKeyIds = stockKeyId ? [stockKeyId] : stockKeys.map((key) => key.stockKeyId);
  const openRequestNumber = await findOpenRequestNumberOnKeys(tx, { branchId, stockKeyIds });
  if (openRequestNumber !== null) {
    const field = stockKeyId ? 'stockKeyId' : 'stockKeys';
    throw new DecisionRefusal(qualityStockKeyErrors.underInspection, field, [openRequestNumber]);
  }
}

/** Ready only when every key sits in a quality location; a key inventory does not know does not. */
async function startingStateOfKeys(
  tx: AppDatabase,
  { lookupStockPlaces }: NewRequestFactoryInput['ports'],
  stockKeyIds: readonly string[],
): Promise<'ready' | 'requested'> {
  if (!lookupStockPlaces) {
    throw new Error(
      'Creating a request from handling units needs the lookupStockPlaces port, and the host did not wire it.',
    );
  }
  const places = await lookupStockPlaces(tx, stockKeyIds);
  const allInQualityPlaces = stockKeyIds.every(
    (stockKeyId) => places.get(stockKeyId)?.locationType === QUALITY_LOCATION_TYPE,
  );
  return allInQualityPlaces ? 'ready' : 'requested';
}

/** Ready when the stock already sits in a quality location, or when there is no stock to wait for. */
async function startingState(
  tx: AppDatabase,
  ports: NewRequestFactoryInput['ports'],
  { content, stockKeys }: RequestToStore,
): Promise<'ready' | 'requested'> {
  if (stockKeys.length > 0) {
    const stockKeyIds = stockKeys.map((key) => key.stockKeyId);
    return startingStateOfKeys(tx, ports, stockKeyIds);
  }
  if (!content.stockKeyId) {
    return 'ready';
  }
  const locationType = await ports.lookupStockLocationType(tx, content.stockKeyId);
  return locationType === QUALITY_LOCATION_TYPE ? 'ready' : 'requested';
}

function requestContent(input: CreateInspectionRequestInput): RequestContent {
  return {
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
    previousRequestId: input.previousRequestId,
    note: input.note,
  };
}

function auditedRequest(row: NewInspectionRequest, stockKeyCount: number): AuditedRow {
  const variantFields = row.variantId ? [{ field: 'variant_id', after: row.variantId }] : [];
  const previousFields = row.previousRequestId
    ? [{ field: 'previous_request_id', after: row.previousRequestId }]
    : [];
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
      ...previousFields,
    ],
  };
}

async function insertRequest(
  session: NewRequestSession,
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

/**
 * Works out the state of a new request, numbers it, stores it with its stock keys and, once the
 * outermost command has committed, tells the inspectors.
 */
export async function storeNewRequest(
  session: NewRequestSession,
  { branchId, companyId, ports }: NewRequestFactoryInput,
  request: RequestToStore,
): Promise<{ requestId: string; state: 'ready' | 'requested'; auditedRow: AuditedRow }> {
  const { tx, stamp } = session;
  const state = await startingState(tx, ports, request);
  const { number } = await allocate(tx, {
    companyId,
    documentType: INSPECTION_REQUEST_NUMBER_TYPE,
  });
  await refuseStockUnderInspection(tx, branchId, request);
  const row = { ...request.content, id: uuidv7(), branchId, number, state };
  await insertRequest(session, row, request.stockKeys);
  const tell = ports.inspectionRequested;
  if (tell) {
    session.afterCommit?.(() =>
      tell({ tenantId: stamp.tenantId, branchId, requestId: row.id, number }),
    );
  }
  return { requestId: row.id, state, auditedRow: auditedRequest(row, request.stockKeys.length) };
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
      const { input, stamp, scope } = session;
      if (!scope.branchIds.includes(factory.branchId)) {
        throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside your scope.');
      }
      refuseLineWithPrevious(input);
      if (input.previousRequestId !== null) {
        const previous = { requestId: input.previousRequestId, branchId: factory.branchId };
        await refuseUnfollowable(session.tx, previous);
      }
      await checkReferences(session, factory.ports);
      checkStockKeysAddUp(input);
      const { requestId, state, auditedRow } = await storeNewRequest(session, factory, {
        content: requestContent(input),
        stockKeys: stockKeyRows(input),
      });
      return {
        result: { commandId: input.commandId, requestId, version: stamp.version, state },
        auditedRows: [auditedRow],
      };
    },
  };
}
