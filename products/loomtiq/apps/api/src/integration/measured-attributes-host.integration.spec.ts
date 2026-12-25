import 'reflect-metadata';
import { permissionKey } from '@loomtiq/auth';
import {
  inventoryMovementPaths,
  stockPageSchema,
  type StockAttribute,
  type StockLine,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { createInspectionRequestCommand } from '@loomtiq/quality';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { rmSync } from 'node:fs';
import { commandCaller, freshCatalogue } from '../demo/seed-context';
import { buildModulePorts } from '../modules/ports';
import {
  apparelEditionAt,
  editedApparelPack,
  widthLinkedTo,
  type PackEdit,
} from '../modules/edited-pack-support';
import { registeredPermissions } from '../permissions';
import { THREAD_CODE, receiveMarkedCartons } from './carton-announcement-support';
import { locationIdOf, useInspectionHost, type InspectionShift } from './inspection-host-support';
import { rollInspectionSteps } from './roll-inspection-support';

const database = useTestDatabase();
const CARTON_COUNT = 2;
const PIECES = '20';
const CARTON_PIECES = '10';
/** The inspector measures 57 inches; 57 × 2.54 = 144.78. */
const WIDTH_IN_CENTIMETRES = { value: '144.78', unit: 'CMT', source: 'measured' };
const CARTON_TAKES = '"mayContain": ["cone"], "requiredAttributes": [], "attributes": [';
const CARTON_TAKES_WIDTH: PackEdit = {
  file: 'inventory/handling-unit-types.json',
  was: CARTON_TAKES,
  now: `${CARTON_TAKES}"actual_width", `,
};

/** The steps of a decision on a host whose pack has these edits. */
function useLinkedHost(edits: readonly PackEdit[]) {
  const packRoot = editedApparelPack(edits);
  const edition = apparelEditionAt(packRoot);
  const host = useInspectionHost(database, { edition });
  const { rollRequest, inspectorWrite, inspectLot } = rollInspectionSteps(host);

  afterAll(() => rmSync(packRoot, { recursive: true, force: true }));

  function receiveCartons(shift: InspectionShift): Promise<void> {
    return receiveMarkedCartons(host, shift, {
      cartonCount: CARTON_COUNT,
      cartonPieces: CARTON_PIECES,
      linePieces: PIECES,
      keptInUnits: true,
      placeCode: 'QUA-01',
    });
  }

  async function threadStock(shift: InspectionShift): Promise<StockLine[]> {
    const page = await host.step(shift, {
      method: 'GET',
      path: `/v1/inventory/stock?itemId=${shift.seeded.itemIds[THREAD_CODE]}`,
      bearer: shift.storekeeper,
    });
    return stockPageSchema.parse(page).rows;
  }

  /** The inspector measures every unit of the thread's request, then decides it. */
  async function inspectAndDecide(
    shift: InspectionShift,
    request: Parameters<typeof inspectLot>[1],
    action: 'release' | 'reject',
  ): Promise<void> {
    const run = await inspectLot(shift, request, []);
    await inspectorWrite(shift, `/v1/quality/requests/${request.requestId}/disposition`, {
      requestId: request.requestId,
      expectedRequestVersion: run.requestVersion,
      action,
      reason: action === 'reject' ? 'Not needed' : null,
    });
  }

  return {
    ...host,
    edition,
    receiveCartons,
    threadStock,
    inspectAndDecide,
    cartonRequest: (shift: InspectionShift) => rollRequest(shift, THREAD_CODE),
  };
}

const statusAndUnitValues = (row: StockLine): [string, StockAttribute[] | undefined] => [
  row.status,
  row.handlingUnit?.attributes,
];

describe('a decision when a measured width is linked to an attribute of handling units', () => {
  const host = useLinkedHost([widthLinkedTo('actual_width'), CARTON_TAKES_WIDTH]);
  const measuredWidth = { code: 'actual_width', ...WIDTH_IN_CENTIMETRES };

  it('#1422 TC5 writes the width to each released carton, in the unit of the attribute', async () => {
    const shift = await host.startShift();
    await host.receiveCartons(shift);

    await host.inspectAndDecide(shift, await host.cartonRequest(shift), 'release');

    expect((await host.threadStock(shift)).map(statusAndUnitValues)).toEqual(
      Array.from({ length: CARTON_COUNT }, () => ['available', [measuredWidth]]),
    );
  });

  it('#1422 TC8 lets the demo quality inspector write the width when the lot is rejected', async () => {
    const shift = await host.startShift();
    await host.receiveCartons(shift);

    await host.inspectAndDecide(shift, await host.cartonRequest(shift), 'reject');

    expect((await host.threadStock(shift)).map(statusAndUnitValues)).toEqual(
      Array.from({ length: CARTON_COUNT }, () => ['blocked', [measuredWidth]]),
    );
  });
});

describe('a decision when a measured width is linked to an attribute of lots', () => {
  const host = useLinkedHost([widthLinkedTo('width')]);

  /** The thread as one lot on hold at the quality place, with no handling unit. */
  async function receiveLot(shift: InspectionShift): Promise<StockLine> {
    const itemId = shift.seeded.itemIds[THREAD_CODE];
    await host.step(shift, {
      method: 'POST',
      path: '/v1/inventory/tracking-policy/dimensions',
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        itemId,
        lotTracked: true,
        expiryRequired: false,
        handlingUnitTracked: false,
      },
    });
    await host.step(shift, {
      method: 'POST',
      path: inventoryMovementPaths.receipt,
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        sourceDocument: null,
        lines: [
          {
            itemId,
            variantId: null,
            quantity: { value: PIECES, unit: 'H87' },
            toLocationId: locationIdOf(shift, 'QUA-01'),
            lot: { code: 'LOT-1' },
            holdForInspection: true,
          },
        ],
      },
    });
    const [held] = await host.threadStock(shift);
    if (!held) {
      throw new Error('The received lot is not in stock.');
    }
    return held;
  }

  /** No route makes a request for one stock key, so the command runs as the owner. */
  async function requestInspection(shift: InspectionShift, held: StockLine) {
    const resolver = orgScopeResolver(database.app);
    const ports = buildModulePorts({
      db: database.app,
      resolver,
      edition: host.edition,
    });
    const { tenantId, userId } = shift.ownerIdentity;
    const caller = await commandCaller({
      db: database.app,
      catalogue: freshCatalogue(),
      resolver,
      auth: { tenantId, userId, assignment: { level: 'corporate' } },
      granted: new Set(registeredPermissions.map(permissionKey)),
      actorLabel: 'Owner',
    });
    const { data: created } = await executeCommand(
      caller,
      createInspectionRequestCommand({
        branchId: shift.branchId,
        companyId: await withScopedTransaction(database.app, caller.auth, resolver, (tx) =>
          ports.quality.companyOfBranch(tx, shift.branchId),
        ),
        ports: ports.quality,
      }),
      {
        commandId: uuidv7(),
        kind: 'ad_hoc',
        source: 'manual',
        sourceDocument: null,
        itemId: held.item.id,
        variantId: null,
        supplierId: null,
        stockKeyId: held.stockKeyId,
        lot: { lotCode: 'LOT-1', quantity: { value: PIECES, unit: 'H87' }, units: [] },
        dueDate: null,
        previousRequestId: null,
      },
    );
    return created;
  }

  it('#1422 TC6 writes the width to the lot of a stock key without a handling unit', async () => {
    const shift = await host.startShift();
    const request = await requestInspection(shift, await receiveLot(shift));

    await host.inspectAndDecide(shift, request, 'release');

    expect(await host.threadStock(shift)).toEqual([
      expect.objectContaining({
        status: 'available',
        lot: expect.objectContaining({
          code: 'LOT-1',
          attributes: [{ code: 'width', ...WIDTH_IN_CENTIMETRES }],
        }),
      }),
    ]);
  });

  it('#1422 TC7 posts the decision and writes nothing where the attribute does not apply', async () => {
    const shift = await host.startShift();
    await host.receiveCartons(shift);

    await host.inspectAndDecide(shift, await host.cartonRequest(shift), 'release');

    expect((await host.threadStock(shift)).map(statusAndUnitValues)).toEqual(
      Array.from({ length: CARTON_COUNT }, () => ['available', []]),
    );
  });
});
