import 'reflect-metadata';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { COMMAND_BODY_LIMIT_BYTES } from '../body-limit';
import { demoPurchaseOrders } from '../demo/seed-data';
import { useInspectionHost, type InspectionShift, type Step } from './inspection-host-support';

const database = useTestDatabase();

const SAVE_PATH = '/v1/purchasing/expected-receipts';
const FABRIC_CODE = 'FAB-WOV-01';
/** The most packages one line may declare. Together they hold what the order line has open. */
const PACKAGES_PER_LINE = 500;
const METRES_PER_ROLL = '0.12';
const OPEN_METRES = '60';
/** The limit of every route before #1128, and still the limit of the routes without a sign-in. */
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

const declaredRolls = (count: number) =>
  Array.from({ length: count }, (_, index) => declaredRoll(index + 1));

/** The seeded order that is not announced yet: its supplier and its fabric line. */
async function openFabricOrder(step: Step, shift: InspectionShift) {
  const order = await step<{
    supplier: { id: string };
    lines: { lineId: string; item: { code: string } }[];
  }>(shift, {
    method: 'GET',
    path: `/v1/purchasing/purchase-orders/${shift.seeded.purchaseOrderIds[demoPurchaseOrders.length]}`,
    bearer: shift.owner,
  });
  const fabric = order.lines.find((line) => line.item.code === FABRIC_CODE);
  if (!fabric) {
    throw new Error(`The seeded open order has no ${FABRIC_CODE}.`);
  }
  return { supplierId: order.supplier.id, purchaseOrderLineId: fabric.lineId };
}

describe('body limits of the host', () => {
  const { attempt, step, startShift } = useInspectionHost(database);

  it('#1128 TC1 saves an expected receipt of 500 packages with lots, weights and attributes', async () => {
    const shift = await startShift();
    const { supplierId, purchaseOrderLineId } = await openFabricOrder(step, shift);
    const body = {
      commandId: uuidv7(),
      expectedReceiptId: null,
      expectedVersion: null,
      supplierId,
      expectedArrivalDate: shift.seeded.businessDate,
      supplierDocumentRef: null,
      vehicleRef: null,
      replaces: null,
      source: null,
      lines: [
        {
          purchaseOrderLineId,
          quantity: { value: OPEN_METRES, unit: 'MTR' },
          supplierLotCode: null,
          units: declaredRolls(PACKAGES_PER_LINE),
        },
      ],
    };
    expect(JSON.stringify(body).length).toBeGreaterThan(SMALL_LIMIT_BYTES);

    const answer = await attempt(shift, {
      method: 'POST',
      path: SAVE_PATH,
      bearer: shift.owner,
      body,
    });

    expect(answer).toMatchObject({ status: 200, body: { ['data']: { version: 1 } } });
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

  it('#1128 TC1 the limit holds the most packages one receipt prints labels for', () => {
    const PACKAGES_PER_RECEIPT = 2000;

    expect(JSON.stringify(declaredRolls(PACKAGES_PER_RECEIPT)).length).toBeLessThan(
      COMMAND_BODY_LIMIT_BYTES,
    );
  });
});
