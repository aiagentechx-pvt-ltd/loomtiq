import 'reflect-metadata';
import {
  dispatchResultSchema,
  gatePassRegisterPaths,
  gatePassRegisterSchema,
  gatePassResultSchema,
  stockPageSchema,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { demoFinishedGoods, demoRoles } from '../demo/seed-data';
import { hostUsers } from './host-support';
import { useInspectionHost, type InspectionShift } from './inspection-host-support';

const database = useTestDatabase();
const GUARD_KEYS = demoRoles.find((role) => role.code === 'gate-guard')?.permissionKeys ?? [];

describe('#1811 the gate pass register through the host', () => {
  const host = useInspectionHost(database);
  const { makeUser } = hostUsers(database, host.issuer);

  const post = (shift: InspectionShift, path: string, fields: object) =>
    host.step(shift, {
      method: 'POST',
      path,
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        businessDate: shift.seeded.businessDate,
        vehicleRef: 'TRK-4471',
        driverName: 'Demo driver',
        ...fields,
      },
    });

  async function issueInboundPass(shift: InspectionShift) {
    const [expectedReceiptId] = shift.seeded.expectedReceiptIds;
    if (!expectedReceiptId) {
      throw new Error('The seed made no expected receipt.');
    }
    const issued = await post(shift, '/v1/purchasing/gate-passes', { expectedReceiptId });
    return { ...gatePassResultSchema.parse(issued), expectedReceiptId };
  }

  async function dispatchLooseStock(shift: InspectionShift) {
    const itemId = shift.seeded.itemIds[demoFinishedGoods.itemCode];
    const page = stockPageSchema.parse(
      await host.step(shift, {
        method: 'GET',
        path: `/v1/inventory/stock?itemId=${itemId}&pageSize=50`,
        bearer: shift.owner,
      }),
    );
    const loose = page.rows.find((line) => line.handlingUnit === null);
    if (!loose) {
      throw new Error('The seed left no loose finished stock.');
    }
    const created = await post(shift, '/v1/shipping/dispatches', {
      customerName: 'Customer A',
      customerReference: 'ORD-0001',
      lines: [
        {
          kind: 'stock',
          stockKeyId: loose.stockKeyId,
          quantity: { value: '1', unit: loose.onHand.unit },
        },
      ],
    });
    return dispatchResultSchema.parse(created);
  }

  /** The register as a guard of the branch reads it, with the demo role's keys alone. */
  async function registerRows(shift: InspectionShift, bearer: string) {
    const register = await host.step(shift, {
      method: 'GET',
      path: gatePassRegisterPaths.register,
      bearer,
    });
    return gatePassRegisterSchema.parse(register).rows;
  }

  // Both cases share one shift: seeding a branch is slow.
  it('#1811 TC1 serves both kinds, and TC2 the inbound passes alone while nothing was dispatched', async () => {
    const shift = await host.startShift();
    const guard = await (await makeUser('GUARD-1', GUARD_KEYS, shift.branchId)).token();
    const inbound = await issueInboundPass(shift);
    await post(shift, '/v1/gate/visits', { expectedReceiptIds: [inbound.expectedReceiptId] });

    const inboundRow = {
      number: inbound.number,
      direction: 'inbound',
      state: 'on_site',
      document: { id: inbound.expectedReceiptId },
    };
    expect(await registerRows(shift, guard)).toMatchObject([inboundRow]);

    const outbound = await dispatchLooseStock(shift);

    expect(await registerRows(shift, guard)).toMatchObject([
      {
        number: outbound.passNumber,
        direction: 'outbound',
        state: 'issued',
        partyName: 'Customer A',
        document: { id: outbound.dispatchId, number: outbound.number },
      },
      inboundRow,
    ]);
  });
});
