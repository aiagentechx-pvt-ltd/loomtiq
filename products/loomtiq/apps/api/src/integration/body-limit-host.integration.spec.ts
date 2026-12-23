import 'reflect-metadata';
import { purchasingLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { COMMAND_BODY_LIMIT_BYTES } from '../body-limit';
import { useInspectionHost, type InspectionShift, type Step } from './inspection-host-support';

const database = useTestDatabase();

const ORDERS_PATH = '/v1/purchasing/purchase-orders';
const SAVE_PATH = '/v1/purchasing/expected-receipts';
const FABRIC_CODE = 'FAB-WOV-01';
/** The most packages one receipt prints labels for, 500 to a line (`declaredUnitsPerLineMax`). */
const LINE_COUNT = purchasingLimits.labelsPerReceiptMax / purchasingLimits.declaredUnitsPerLineMax;
/** 500 rolls of 0.12 m make a line of 60 m. */
const METRES_PER_ROLL = '0.12';
const METRES_PER_LINE = { value: '60', unit: 'MTR' };
/** The framework's default, which the routes without a sign-in keep. */
const SMALL_LIMIT_BYTES = 100 * 1024;

/** A roll as a supplier declares it: its lot, both weights and the pack's three attributes. */
function declaredRoll(number: number) {
  return {
    label: `ROLL-2026-${String(number).padStart(6, '0')}`,
    typeKey: 'roll',
    lotCode: 'LOT-2026-11-0042',
    quantity: { value: METRES_PER_ROLL, unit: 'MTR' },
    netWeight: { value: '30.6', unit: 'KGM' },
    grossWeight: { value: '31.4', unit: 'KGM' },
    attributes: [
      { code: 'actual_length', value: METRES_PER_ROLL, unit: 'MTR', source: 'supplier' },
      { code: 'actual_width', value: '147', unit: 'CMT', source: 'supplier' },
      { code: 'shade_band', value: 'A', source: 'supplier' },
    ],
  };
}

/** The rolls of one line, numbered on from the line before. */
function declaredRolls(lineIndex: number) {
  const { declaredUnitsPerLineMax } = purchasingLimits;
  return Array.from({ length: declaredUnitsPerLineMax }, (_, index) =>
    declaredRoll(lineIndex * declaredUnitsPerLineMax + index + 1),
  );
}

interface FabricOrder {
  supplier: { id: string };
  lines: { lineId: string; item: { id: string; code: string } }[];
}

/** A confirmed order with a line of fabric for each line of the large receipt. */
async function confirmedFabricOrder(step: Step, shift: InspectionShift): Promise<FabricOrder> {
  const readOrder = (purchaseOrderId: string) =>
    step<FabricOrder>(shift, {
      method: 'GET',
      path: `${ORDERS_PATH}/${purchaseOrderId}`,
      bearer: shift.owner,
    });
  const seededOrderId = shift.seeded.purchaseOrderIds[0];
  if (!seededOrderId) {
    throw new Error('The demo seeded no purchase order.');
  }
  const seeded = await readOrder(seededOrderId);
  const fabric = seeded.lines.find((line) => line.item.code === FABRIC_CODE);
  if (!fabric) {
    throw new Error(`The first seeded order has no ${FABRIC_CODE}.`);
  }
  const { purchaseOrderId } = await step<{ purchaseOrderId: string }>(shift, {
    method: 'POST',
    path: ORDERS_PATH,
    bearer: shift.owner,
    body: {
      commandId: uuidv7(),
      purchaseOrderId: null,
      expectedVersion: null,
      supplierId: seeded.supplier.id,
      orderDate: shift.seeded.businessDate,
      note: null,
      lines: Array.from({ length: LINE_COUNT }, () => ({
        lineId: null,
        itemId: fabric.item.id,
        variantId: null,
        orderedQuantity: METRES_PER_LINE,
        expectedDate: null,
        note: null,
      })),
    },
  });
  await step(shift, {
    method: 'POST',
    path: `${ORDERS_PATH}/${purchaseOrderId}/confirm`,
    bearer: shift.approver,
    body: {
      commandId: uuidv7(),
      purchaseOrderId,
      expectedVersion: 1,
    },
  });
  return readOrder(purchaseOrderId);
}

describe('body limits of the host', () => {
  const { attempt, step, startShift } = useInspectionHost(database);

  it('#1128 TC1 saves an expected receipt of 2,000 packages with lots, weights and attributes', async () => {
    const shift = await startShift();
    const order = await confirmedFabricOrder(step, shift);
    const body = {
      commandId: uuidv7(),
      expectedReceiptId: null,
      expectedVersion: null,
      supplierId: order.supplier.id,
      expectedArrivalDate: shift.seeded.businessDate,
      supplierDocumentRef: null,
      vehicleRef: null,
      replaces: null,
      source: null,
      lines: order.lines.map((line, lineIndex) => ({
        purchaseOrderLineId: line.lineId,
        quantity: METRES_PER_LINE,
        supplierLotCode: null,
        units: declaredRolls(lineIndex),
      })),
    };
    expect(JSON.stringify(body).length).toBeGreaterThan(SMALL_LIMIT_BYTES);

    const { expectedReceiptId } = await step<{ expectedReceiptId: string }>(shift, {
      method: 'POST',
      path: SAVE_PATH,
      bearer: shift.owner,
      body,
    });

    const saved = await step<{ lines: { units: unknown[] }[] }>(shift, {
      method: 'GET',
      path: `${SAVE_PATH}/${expectedReceiptId}`,
      bearer: shift.owner,
    });
    const packages = saved.lines.flatMap((line) => line.units);
    expect(packages).toHaveLength(purchasingLimits.labelsPerReceiptMax);
    const lastRoll = declaredRoll(purchasingLimits.labelsPerReceiptMax);
    expect(packages).toContainEqual(expect.objectContaining(lastRoll));
  });

  it('#1128 TC2 refuses a command over the limit with a code the screen can show', async () => {
    const shift = await startShift();

    const answer = await attempt(shift, {
      method: 'POST',
      path: SAVE_PATH,
      bearer: shift.owner,
      body: { note: 'x'.repeat(COMMAND_BODY_LIMIT_BYTES) },
    });

    expect(answer).toEqual({
      status: 413,
      body: {
        code: 'command_too_large',
        message: 'This document is too large to save. Split it into smaller documents.',
      },
    });
  });

  it('#1128 TC4 a route without a sign-in keeps the small limit', async () => {
    const shift = await startShift();

    const answer = await attempt(shift, {
      method: 'POST',
      path: '/auth/session/unlock',
      bearer: shift.owner,
      body: { password: 'x'.repeat(SMALL_LIMIT_BYTES) },
    });

    expect(answer.status).toBe(413);
  });
});
