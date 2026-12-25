import {
  documentNumberErrors,
  itemMasterMessages,
  materialRequestMessages,
  raiseMaterialRequestCommandSchema,
  raiseMaterialRequestResultSchema,
  type RaiseMaterialRequestCommand,
  type RaiseMaterialRequestResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { allocate, NumberingError } from '@loomtiq/numbering';
import {
  refuseUniqueViolation,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { materialRequestSave } from '../domain/permissions';
import { findItemVariantCopy } from '../infra/item-copy-repository';
import { findLocation } from '../infra/location-repository';
import {
  insertMaterialRequest,
  MATERIAL_REQUEST_NUMBER_INDEX,
  type NewMaterialRequest,
  type NewMaterialRequestLine,
} from '../infra/material-request-repository';
import {
  baseQuantityOf,
  newQuantities,
  refuse,
  refuseTooManyDecimals,
  refuseWith,
} from './line-support';
import type { InventoryPorts } from './ports';
import { loadPostingLookups, type PostingLookups } from './posting-lookups';

const MATERIAL_REQUEST_NUMBER_TYPE = 'material_request';
const PRODUCTION_LOCATION_TYPE = 'production';
const LOCATION_NOT_FOUND = 'The location was not found in this branch.';
const LOCATION_INACTIVE = 'The location is inactive. Choose an active one.';
const VARIANT_NOT_OF_ITEM = 'The variant does not belong to the item.';
const NO_NUMBER_SERIES = 'The company has no number series for this document type.';

export interface RaiseMaterialRequestFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
  /**
   * Set by a host whose caller worked out the quantities itself, such as the release of an order:
   * nobody typed them, so nobody could correct a refused one. It is never a body field and no route
   * sets it.
   */
  readonly quantitiesAlreadyChecked?: true;
}

type Session = CommandSession<RaiseMaterialRequestCommand>;

async function checkProductionPlace(
  tx: AppDatabase,
  factory: RaiseMaterialRequestFactoryInput,
  toLocationId: string,
): Promise<void> {
  const place = await findLocation(tx, toLocationId);
  if (!place || place.branchId !== factory.branchId) {
    refuse('toLocationId', LOCATION_NOT_FOUND, toLocationId);
  }
  if (!place.active) {
    refuse('toLocationId', LOCATION_INACTIVE, toLocationId);
  }
  if (place.locationType !== PRODUCTION_LOCATION_TYPE) {
    refuse('toLocationId', materialRequestMessages.toLocationNotProduction, place.locationType);
  }
}

async function lineRow(
  session: Session,
  lookups: PostingLookups,
  placed: { line: RaiseMaterialRequestCommand['lines'][number]; index: number },
): Promise<NewMaterialRequestLine> {
  const { line, index } = placed;
  const field = `lines.${index}`;
  const item = lookups.itemOf(line.itemId);
  if (!item) {
    return refuse(`${field}.itemId`, itemMasterMessages.itemNotFound, line.itemId);
  }
  if (line.variantId !== null) {
    const variant = await findItemVariantCopy(session.tx, line.variantId);
    if (!variant || variant.itemId !== item.id) {
      return refuse(`${field}.variantId`, VARIANT_NOT_OF_ITEM, line.variantId);
    }
  }
  const base = baseQuantityOf(lookups.unitCodes, { quantity: line.quantity, item, field });
  return {
    id: uuidv7(),
    itemId: item.id,
    variantId: line.variantId,
    requestedQuantityValue: line.quantity.value,
    requestedQuantityUnit: line.quantity.unit,
    requestedBase: base.baseQuantity.value,
  };
}

async function allocateNumber(tx: AppDatabase, companyId: string): Promise<string> {
  try {
    const { number } = await allocate(tx, {
      companyId,
      documentType: MATERIAL_REQUEST_NUMBER_TYPE,
    });
    return number;
  } catch (error) {
    if (error instanceof NumberingError && error.code === 'series_not_found') {
      return refuse('number', NO_NUMBER_SERIES, MATERIAL_REQUEST_NUMBER_TYPE);
    }
    throw error;
  }
}

function requestRow(
  session: Session,
  placement: { id: string; branchId: string; number: string },
): NewMaterialRequest {
  const { input, actor } = session;
  return {
    ...placement,
    forDocumentType: input.forDocument?.type ?? null,
    forDocumentId: input.forDocument?.id ?? null,
    forDocumentCode: input.forDocument?.code ?? null,
    neededBy: input.neededBy,
    raisedOn: input.businessDate,
    toLocationId: input.toLocationId,
    note: input.note ?? null,
    raisedByName: actor.label,
  };
}

function auditedRows(
  request: NewMaterialRequest,
  lines: readonly NewMaterialRequestLine[],
): AuditedRow[] {
  return [
    {
      entity: 'material_request',
      entityId: request.id,
      action: 'insert',
      branchId: request.branchId,
      fields: [
        { field: 'number', after: request.number },
        { field: 'state', after: 'open' },
        { field: 'line_count', after: lines.length },
      ],
    },
    ...lines.map((line) => ({
      entity: 'material_request_line',
      entityId: line.id,
      action: 'insert' as const,
      branchId: request.branchId,
      fields: [
        { field: 'item_id', after: line.itemId },
        { field: 'requested_base', after: line.requestedBase },
      ],
    })),
  ];
}

/** The items of the lines and their base units, once every entered quantity passed its check. */
async function loadCheckedLookups(
  session: Session,
  factory: RaiseMaterialRequestFactoryInput,
): Promise<PostingLookups> {
  const { lines } = session.input;
  const lookups = await loadPostingLookups(session.tx, factory.ports, {
    stockKeyIds: [],
    itemIds: lines.map((line) => line.itemId),
    locationIds: [],
  });
  if (factory.quantitiesAlreadyChecked !== true) {
    await refuseTooManyDecimals(
      session,
      { ...factory, unitCodes: lookups.unitCodes },
      newQuantities(lines, lookups),
    );
  }
  return lookups;
}

/** Raises a numbered request for stock to be issued to a production place by a date. */
export function raiseMaterialRequestCommand(
  factory: RaiseMaterialRequestFactoryInput,
): CommandDefinition<RaiseMaterialRequestCommand, RaiseMaterialRequestResult> {
  return {
    module: 'inventory',
    name: 'raise_material_request',
    permission: { kind: 'catalogue', key: permissionKey(materialRequestSave) },
    schema: raiseMaterialRequestCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: raiseMaterialRequestResultSchema,
    handle: async (session) => {
      const { input, tx, scope } = session;
      if (!scope.branchIds.includes(factory.branchId)) {
        refuse('branch', 'The branch is outside your scope.', factory.branchId);
      }
      await checkProductionPlace(tx, factory, input.toLocationId);
      const lookups = await loadCheckedLookups(session, factory);
      const lines: NewMaterialRequestLine[] = [];
      for (const [index, line] of input.lines.entries()) {
        lines.push(await lineRow(session, lookups, { line, index }));
      }
      const companyId = await factory.ports.companyOfBranch(tx, factory.branchId);
      const number = await allocateNumber(tx, companyId);
      const request = requestRow(session, {
        id: uuidv7(),
        branchId: factory.branchId,
        number,
      });
      await refuseUniqueViolation(
        insertMaterialRequest(tx, { stamp: session.stamp, request, lines }),
        {
          constraint: MATERIAL_REQUEST_NUMBER_INDEX,
          refuse: () =>
            refuseWith(
              documentNumberErrors.numberTaken,
              'number',
              `${MATERIAL_REQUEST_NUMBER_TYPE} ${number}`,
            ),
        },
      );
      return {
        result: {
          commandId: input.commandId,
          materialRequestId: request.id,
          number,
          lineIds: lines.map((line) => line.id),
        },
        auditedRows: auditedRows(request, lines),
      };
    },
  };
}
