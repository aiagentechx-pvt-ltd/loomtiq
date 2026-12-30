import { uuidv7 } from '@loomtiq/db';
import { asUser, type SeededTenant } from '@loomtiq/testing';
import { listGatePasses } from '../../index';
import type { GatePassPage } from '../../infra/dispatch-queries';
import { branchOf, database, home, insertDispatch, type NewDispatch } from './dispatch-fixture';

const NOON = Date.parse('2026-12-29T12:00:00.000Z');
const MILLIS_PER_MINUTE = 60_000;
const minutesAfterNoon = (minutes: number) => new Date(NOON + minutes * MILLIS_PER_MINUTE);

/** A dispatch made so many minutes after noon. */
function storeDispatch(
  minutes: number,
  overrides: NewDispatch = {},
  tenant: SeededTenant = home(),
): Promise<string> {
  return asUser(database, tenant.users.corporate, (tx) =>
    insertDispatch(tx, tenant, { createdAt: minutesAfterNoon(minutes), ...overrides }),
  );
}

const passes = (page: Partial<GatePassPage> = {}) =>
  asUser(database, home().users.corporate, (tx) =>
    listGatePasses(tx, { branchId: branchOf(home()), limit: 50, ...page }),
  );
const idsOf = (listed: Awaited<ReturnType<typeof passes>>) => listed.map((pass) => pass.gatePassId);

describe('the outbound passes of a branch', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1809 TC1 lists passes before an instant', async () => {
    const first = await storeDispatch(1);
    const second = await storeDispatch(2);
    const tied = await storeDispatch(3);
    const newest = await storeDispatch(3);
    const after = { issuedAt: minutesAfterNoon(3), gatePassId: newest };

    expect(idsOf(await passes())).toEqual([newest, tied, second, first]);
    expect(idsOf(await passes({ after }))).toEqual([tied, second, first]);
    expect(idsOf(await passes({ after, limit: 2 }))).toEqual([tied, second]);
  });

  it('#1809 TC1 shows the customer, the dispatch and when it left', async () => {
    const leftAt = new Date('2026-12-29T15:00:00.000Z');
    const id = await storeDispatch(1, {
      number: 'DS-0019',
      passNumber: 'GP-0932',
      customerName: 'Northline Stores',
      sealRef: 'LK-88120',
      deliveryNoteRef: 'DN-1140',
      status: 'shipped',
      shippedAt: leftAt,
      shippedById: home().users.corporate.id,
      shippedByName: 'Guard A',
      shipMovementId: uuidv7(),
    });

    expect(await passes()).toEqual([
      {
        gatePassId: id,
        number: 'GP-0932',
        vehicleRef: 'TRK-4471',
        driverName: 'Driver A',
        sealRef: 'LK-88120',
        partyName: 'Northline Stores',
        document: { id, number: 'DS-0019' },
        paperRef: 'DN-1140',
        issuedAt: minutesAfterNoon(1),
        isCancelled: false,
        leftAt,
      },
    ]);
  });

  it.each([
    { name: 'pass number', search: 'gp-0932' },
    { name: 'vehicle', search: 'k_4%' },
    { name: 'dispatch', search: 'DS-0019' },
    { name: 'delivery note', search: 'n-1140' },
  ])('#1809 TC1 finds a pass by a part of its $name', async ({ search }) => {
    const wanted = await storeDispatch(1, {
      number: 'DS-0019',
      passNumber: 'GP-0932',
      vehicleRef: 'TRK_4%1',
      deliveryNoteRef: 'DN-1140',
    });
    await storeDispatch(2);

    expect(idsOf(await passes({ search }))).toEqual([wanted]);
  });

  it('#1809 TC2 keeps a cancelled pass', async () => {
    const id = await storeDispatch(1, { status: 'cancelled' });

    expect(await passes()).toMatchObject([{ gatePassId: id, isCancelled: true, leftAt: null }]);
  });

  it('#1809 TC3 keeps to the branch', async () => {
    const own = await storeDispatch(1);
    const [, otherBranch] = home().branches;
    const otherTenant = database.fixture.tenants[1];
    if (!otherBranch || !otherTenant) {
      throw new Error('the fixture needs a second branch and a second tenant');
    }
    await storeDispatch(2, { branchId: otherBranch.id });
    await storeDispatch(3, {}, otherTenant);

    expect(idsOf(await passes())).toEqual([own]);
    expect(await passes({ branchId: branchOf(otherTenant) })).toEqual([]);
  });
});
