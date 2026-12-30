import {
  gatePassRegisterMessages,
  gatePassRegisterQuerySchema,
  gatePassRegisterRowSchema,
} from '../src/gate-pass-register';

const inbound = {
  gatePassId: '0199b2a0-7c31-7abc-8def-000000000001',
  number: 'GP-00012',
  direction: 'inbound',
  state: 'on_site',
  vehicleRef: 'TRK-4471',
  driverName: 'Rahul',
  sealRef: 'SL-220931',
  partyName: 'Meridian Fabrics',
  document: { id: '0199b2a0-7c31-7abc-8def-000000000002', number: 'ER-00007' },
  paperRef: 'PL-77134',
  issuedAt: '2026-12-30T03:00:00.000Z',
  gateInAt: '2026-12-30T04:00:00.000Z',
  gateOutAt: null,
};

const outbound = {
  ...inbound,
  number: 'GP-00013',
  direction: 'outbound',
  state: 'left',
  partyName: 'Northline Stores',
  document: { id: '0199b2a0-7c31-7abc-8def-000000000003', number: 'DS-00019' },
  paperRef: null,
  gateInAt: null,
  gateOutAt: '2026-12-30T05:00:00.000Z',
};

const refusalOf = (row: object) =>
  gatePassRegisterRowSchema.safeParse(row).error?.issues.map((issue) => issue.message);

describe('gate pass register contract', () => {
  it('#1807 TC1 describes both directions', () => {
    expect(gatePassRegisterRowSchema.parse(inbound)).toEqual(inbound);
    expect(gatePassRegisterRowSchema.parse(outbound)).toEqual(outbound);
  });

  it.each([
    { name: 'a vehicle on site without a gate-in', row: { ...inbound, gateInAt: null } },
    {
      name: 'an outbound vehicle on site',
      row: { ...outbound, state: 'on_site', gateOutAt: null },
    },
    { name: 'a pass that left without a gate-out', row: { ...outbound, gateOutAt: null } },
    { name: 'an issued pass with a gate-in', row: { ...inbound, state: 'issued' } },
  ])('#1807 TC1 refuses $name', ({ row }) => {
    expect(refusalOf(row)).toEqual([gatePassRegisterMessages.instantsOfState]);
  });

  it('#1807 TC2 accepts the filters', () => {
    const filters = { direction: 'outbound', state: 'issued', search: 'TRK-44' };

    expect(gatePassRegisterQuerySchema.parse({ ...filters, pageSize: '20' })).toEqual({
      ...filters,
      pageSize: 20,
    });
  });

  it('#1807 TC3 refuses a broken page token', () => {
    const refused = gatePassRegisterQuerySchema.safeParse({ pageToken: 'not a token' });

    expect(refused.error?.issues).toMatchObject([
      { path: ['pageToken'], message: gatePassRegisterMessages.pageTokenInvalid },
    ]);
  });
});
