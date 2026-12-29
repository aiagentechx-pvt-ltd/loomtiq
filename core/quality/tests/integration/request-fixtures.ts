import { PermissionCatalogue } from '@loomtiq/auth';
import {
  changeStatusCommandSchema,
  movementResultSchema,
  placeResultSchema,
  transferCommandSchema,
  type ChangeStatusCommand,
  type CreateInspectionRequestInput,
  type MovementResult,
  type PlaceResult,
  type TransferCommand,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { saveSeries } from '@loomtiq/numbering';
import { asUser, useTestDatabase, type SeededTenant, type SeededUser } from '@loomtiq/testing';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { executeCommand, type CommandDefinition, type WriteCaller } from '@loomtiq/write';
import {
  createInspectionRequestCommand,
  INSPECTION_REQUEST_NUMBER_TYPE,
  permissions,
  type ItemVariantRecord,
  type NamedRecord,
  type QualityPorts,
} from '../../index';
import type { QualityReader } from '../../application/read-worklist';
import type { MovedStockKey, MismatchedStockKey } from '../../application/ports';

export const database = useTestDatabase();
export const catalogue = new PermissionCatalogue();
catalogue.register(permissions);
/** The permission of inventory's status change, which a decision runs as a nested command. */
export const STATUS_CHANGE_KEY = 'inventory.status-change.save';
catalogue.register([
  { module: 'inventory', menu: 'status-change', action: 'save', label: 'Change stock status' },
]);
/** The permission of inventory's transfer, which a move to inspection runs as a nested command. */
const TRANSFER_KEY = 'inventory.transfer.save';
catalogue.register([
  { module: 'inventory', menu: 'transfer', action: 'save', label: 'Transfer stock' },
]);
export const GRANTED = new Set([
  'quality.request.save',
  'quality.request.edit',
  'quality.disposition.save',
  'quality.request.view',
  'quality.inspection-move.save',
  STATUS_CHANGE_KEY,
  TRANSFER_KEY,
]);

export const itemId = uuidv7();
export const inactiveItemId = uuidv7();
const supplierId = uuidv7();
export const inactiveSupplierId = uuidv7();

function record(id: string, active: boolean): NamedRecord {
  return { id, code: id.slice(0, 8), name: 'Sample', active };
}

function lookupIn(records: readonly NamedRecord[]) {
  const byId = new Map(records.map((found) => [found.id, found]));
  return async (_tx: AppDatabase, ids: readonly string[]) =>
    new Map(
      ids.flatMap((id) => {
        const found = byId.get(id);
        return found ? [[id, found] as const] : [];
      }),
    );
}

/** A variant of `itemId`. */
export const variant: ItemVariantRecord = {
  id: uuidv7(),
  itemId,
  code: 'V-1',
  label: 'Large',
  active: true,
};

/** Knows the given variants, whatever is asked. */
export function variantsPort(
  known: readonly ItemVariantRecord[] = [variant],
): NonNullable<QualityPorts['lookupVariants']> {
  return async () => new Map(known.map((found) => [found.id, found]));
}

/** A stock key that sits in a storage location; every other key sits in quarantine. */
export const storageKeyId = uuidv7();

/** A stock key inventory does not know: the places port leaves it out. */
export const unknownKeyId = uuidv7();

export const ports: Pick<
  QualityPorts,
  'lookupItems' | 'lookupSuppliers' | 'lookupStockLocationType' | 'lookupStockPlaces'
> = {
  lookupItems: lookupIn([record(itemId, true), record(inactiveItemId, false)]),
  lookupSuppliers: lookupIn([record(supplierId, true), record(inactiveSupplierId, false)]),
  lookupStockLocationType: async (_tx, stockKeyId) =>
    stockKeyId === storageKeyId ? 'storage' : 'quality',
  lookupStockPlaces: async (_tx, stockKeyIds) =>
    new Map(
      stockKeyIds
        .filter((stockKeyId) => stockKeyId !== unknownKeyId)
        .map((stockKeyId) => [
          stockKeyId,
          {
            locationId: uuidv7(),
            code: 'PLACE',
            name: 'Place',
            locationType: stockKeyId === storageKeyId ? 'storage' : 'quality',
          },
        ]),
    ),
};

export function home(): SeededTenant {
  const tenant = database.fixture.tenants[0];
  if (!tenant) {
    throw new Error('the fixture needs a tenant');
  }
  return tenant;
}

export function branchOf(tenant: SeededTenant, index: 0 | 1) {
  const branch = tenant.branches[index];
  if (!branch) {
    throw new Error(`the fixture needs branch ${index}`);
  }
  return branch;
}

export function stampFor(tenant: SeededTenant) {
  return { tenantId: tenant.id, actorId: tenant.users.corporate.id, at: new Date(), version: 1 };
}

/** Reads quality as the clerk on the first branch; a counting database may stand in for the app's. */
export function clerkReader(db: AppDatabase = database.app): QualityReader {
  const { tenantId, id: userId, assignment } = home().users.corporate;
  return {
    ports,
    branchId: branchOf(home(), 0).id,
    db,
    resolver: database.resolver,
    auth: { tenantId, userId, assignment },
  };
}

export async function callerOf(
  user: SeededUser,
  granted: ReadonlySet<string> = GRANTED,
): Promise<WriteCaller> {
  const auth: VerifiedAuthContext = {
    tenantId: user.tenantId,
    userId: user.id,
    assignment: user.assignment,
  };
  return {
    db: database.app,
    catalogue,
    resolver: database.resolver,
    auth,
    granted,
    scope: await database.resolver.resolve(auth),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

export async function createSeries(user: SeededUser, companyId: string): Promise<void> {
  await asUser(database, user, (tx) =>
    saveSeries(tx, {
      tenantId: user.tenantId,
      actorId: user.id,
      companyId,
      documentType: INSPECTION_REQUEST_NUMBER_TYPE,
      prefix: 'INSP',
      template: 'INSP-{seq:5}',
    }),
  );
}

export function requestBody(overrides: Partial<CreateInspectionRequestInput> = {}) {
  return {
    commandId: uuidv7(),
    kind: 'incoming',
    source: 'goods_receipt',
    sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId: 'L-1' },
    itemId,
    variantId: null,
    supplierId,
    stockKeyId: 'stock-key-1',
    lot: { lotCode: 'LOT-1', quantity: { value: '120.5', unit: 'MTR' }, units: [] },
    dueDate: null,
    previousRequestId: null,
    ...overrides,
  };
}

/** What the third line of order MO-1 made. */
export function outputBody(overrides: Partial<CreateInspectionRequestInput> = {}) {
  return requestBody({
    source: 'production_output',
    sourceDocument: { module: 'production', type: 'production_order', id: 'MO-1', lineId: 'L-3' },
    supplierId: null,
    ...overrides,
  });
}

export async function create(
  user: SeededUser,
  body: unknown,
  extraPorts: Partial<
    Pick<QualityPorts, 'inspectionRequested' | 'lookupStockLocationType' | 'lookupVariants'>
  > = {},
) {
  const branch = branchOf(home(), 0);
  const command = createInspectionRequestCommand({
    branchId: branch.id,
    companyId: branch.companyId,
    ports: { ...ports, ...extraPorts },
  });
  return executeCommand(await callerOf(user), command, body);
}

/** Three handling units, listed out of key order, that add up to the lot of 120.5 MTR. */
export function unitKeys() {
  const [first, second, third] = [uuidv7(), uuidv7(), uuidv7()].sort();
  if (first === undefined || second === undefined || third === undefined) {
    throw new Error('three stock key ids were made');
  }
  return [
    { stockKeyId: third, handlingUnitCode: 'ROLL-3', quantity: { value: '30.25', unit: 'MTR' } },
    { stockKeyId: first, handlingUnitCode: 'ROLL-1', quantity: { value: '50', unit: 'MTR' } },
    { stockKeyId: second, handlingUnitCode: 'ROLL-2', quantity: { value: '40.25', unit: 'MTR' } },
  ];
}

/** Makes a request made of three handling units; its own stock key column stays null. */
export async function createUnitRequest(
  user: SeededUser,
  overrides: Partial<CreateInspectionRequestInput> = {},
) {
  const stockKeys = unitKeys();
  const { data: created } = await create(
    user,
    requestBody({ stockKeyId: null, stockKeys, ...overrides }),
  );
  return { requestId: created.requestId, stockKeys };
}

/** Stands in for inventory's status change and its check of what stays on hold: records each call. */
export function fakeStatusPort() {
  const calls: ChangeStatusCommand[] = [];
  const behaviour: {
    refuse: boolean;
    uncovered: readonly MismatchedStockKey[];
    short: readonly MismatchedStockKey[];
  } = { refuse: false, uncovered: [], short: [] };
  const lockedLines: ChangeStatusCommand['lines'][] = [];
  const checkedKeys: MovedStockKey[] = [];
  const shortCheckedKeys: MovedStockKey[] = [];
  const inner: CommandDefinition<ChangeStatusCommand, MovementResult> = {
    module: 'inventory',
    name: 'change_status',
    permission: { kind: 'catalogue', key: STATUS_CHANGE_KEY },
    schema: changeStatusCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: movementResultSchema,
    handle: async (session) => {
      calls.push(session.input);
      if (behaviour.refuse) {
        throw new Error('insufficient_stock');
      }
      const movementId = uuidv7();
      return {
        result: { commandId: session.input.commandId, movementId, lineIds: [uuidv7()] },
        auditedRows: [
          {
            entity: 'fixture_movement',
            entityId: movementId,
            action: 'insert',
            branchId: null,
            fields: [{ field: 'reason_code', after: session.input.reasonCode }],
          },
        ],
      };
    },
  };
  const changeStockStatus: QualityPorts['changeStockStatus'] = (call) =>
    call.executeNested(inner, call.command);
  const lockStockToReject: QualityPorts['lockStockToReject'] = async (
    _session,
    _branchId,
    lines,
  ) => {
    lockedLines.push(lines);
  };
  const findUncoveredStock: QualityPorts['findUncoveredStock'] = async (
    _tx,
    _branchId,
    movedKeys,
  ) => {
    checkedKeys.push(...movedKeys);
    return behaviour.uncovered;
  };
  /** Only the short keys the caller asks about, as inventory answers. */
  const findShortStock: QualityPorts['findShortStock'] = async (_tx, _branchId, movedKeys) => {
    shortCheckedKeys.push(...movedKeys);
    return behaviour.short.filter((key) =>
      movedKeys.some(({ stockKeyId }) => stockKeyId === key.stockKeyId),
    );
  };
  return {
    lookupStockLocationType: ports.lookupStockLocationType,
    lookupStockPlaces: ports.lookupStockPlaces,
    calls,
    lockedLines,
    checkedKeys,
    shortCheckedKeys,
    behaviour,
    changeStockStatus,
    lockStockToReject,
    findUncoveredStock,
    findShortStock,
  };
}

/** Stands in for inventory's transfer: records each command and names the stock key the lot lands on. */
export function fakeTransferPort() {
  const calls: TransferCommand[] = [];
  const behaviour: { toStockKeyId: string | null } = { toStockKeyId: null };
  const inner: CommandDefinition<TransferCommand, PlaceResult> = {
    module: 'inventory',
    name: 'transfer',
    permission: { kind: 'catalogue', key: TRANSFER_KEY },
    schema: transferCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: placeResultSchema,
    handle: async (session) => {
      calls.push(session.input);
      const movementId = uuidv7();
      return {
        result: {
          commandId: session.input.commandId,
          movementId,
          lineIds: [uuidv7()],
          lines: session.input.lines.map((line) => ({
            lineId: uuidv7(),
            fromStockKeyId: line.stockKeyId,
            toStockKeyId: behaviour.toStockKeyId ?? uuidv7(),
          })),
        },
        auditedRows: [
          {
            entity: 'fixture_movement',
            entityId: movementId,
            action: 'insert',
            branchId: null,
            fields: [{ field: 'note', after: session.input.note ?? null }],
          },
        ],
      };
    },
  };
  const transferStock: QualityPorts['transferStock'] = (call) =>
    call.executeNested(inner, call.command);
  return { calls, behaviour, transferStock };
}
