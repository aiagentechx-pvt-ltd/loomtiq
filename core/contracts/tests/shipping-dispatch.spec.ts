import {
  cancelDispatchSchema,
  createDispatchSchema,
  dispatchErrors,
  dispatchGateOutResultSchema,
  dispatchLookupSchema,
  dispatchMessages,
  dispatchPassCode,
  dispatchSheetSchema,
  readyDispatchesQuerySchema,
} from '../src/shipping-dispatch';

const commandId = '0199b2a0-7c31-7abc-8def-000000000001';
const unitId = '0199b2a0-7c31-7abc-8def-0000000000a1';
const stockKeyId = '0199b2a0-7c31-7abc-8def-0000000000b1';
const otherId = '0199b2a0-7c31-7abc-8def-000000000020';
const passCode = 'dp-3f2b8c1e-5d4a-4b7c-9e1f-0a2b3c4d5e6f';

const unitLine = { kind: 'unit', handlingUnitId: unitId };
const stockLine = { kind: 'stock', stockKeyId, quantity: { value: '4', unit: 'H87' } };

const createBody = {
  commandId,
  businessDate: '2026-12-21',
  customerName: 'Customer A',
  customerReference: 'CO-1',
  vehicleRef: 'KA01AB1234',
  driverName: 'Ravi',
  lines: [unitLine, stockLine],
};

const failures = (input: unknown) => {
  const result = createDispatchSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
};

const person = { id: otherId, name: 'Clerk A' };
const unit = { id: unitId, code: 'PAL-00001', typeKey: 'pallet' };

const readySheet = {
  dispatchId: otherId,
  number: 'DSP-00001',
  status: 'ready',
  version: 1,
  branchName: 'Riverside plant',
  businessDate: '2026-12-21',
  customerName: 'Customer A',
  customerReference: 'CO-1',
  destination: null,
  vehicleRef: 'KA01AB1234',
  driverName: 'Ravi',
  sealRef: null,
  deliveryNoteRef: null,
  passNumber: 'GP-00001',
  passCode,
  createdBy: person,
  createdAt: '2026-12-21T04:30:00.000Z',
  shipped: null,
  lines: [
    {
      lineNumber: 1,
      stockKeyId,
      item: { id: otherId, code: 'item_a', name: 'Item A' },
      variant: null,
      place: { id: otherId, code: 'DOCK-1' },
      lotCode: 'L-2190',
      quantity: { value: '4.000000', unit: 'H87' },
      handlingUnit: unit,
      namedUnit: unit,
    },
    {
      lineNumber: 2,
      stockKeyId: otherId,
      item: { id: otherId, code: 'item_a', name: 'Item A' },
      variant: null,
      place: { id: otherId, code: 'DOCK-1' },
      lotCode: null,
      quantity: { value: '2.000000', unit: 'H87' },
      handlingUnit: null,
      namedUnit: null,
    },
  ],
  unitCount: 1,
};

describe('FGD-T02 dispatch contract', () => {
  it('FGD-T02 TC1 accepts one unit line and one loose line and defaults destination and seal to null', () => {
    const parsed = createDispatchSchema.parse(createBody);
    expect(parsed.destination).toBeNull();
    expect(parsed.sealRef).toBeNull();
  });

  it('#462 TC1 takes a delivery note without the spaces around it, and none when it is left out', () => {
    const typed = createDispatchSchema.parse({ ...createBody, deliveryNoteRef: ' DN-1140 ' });
    const leftOut = createDispatchSchema.parse(createBody);

    expect(typed.deliveryNoteRef).toBe('DN-1140');
    expect(leftOut.deliveryNoteRef).toBeNull();
  });

  it.each([
    [
      'a command id that is not UUIDv7',
      { commandId: '0199b2a0-7c31-4abc-8def-000000000001' },
      'commandId',
    ],
    ['no business date', { businessDate: undefined }, 'businessDate'],
    ['no lines', { lines: [] }, 'lines'],
    [
      'a quantity sent as a number',
      { lines: [{ ...stockLine, quantity: { value: 4, unit: 'H87' } }] },
      'lines.0.quantity.value',
    ],
    [
      'a zero quantity',
      { lines: [{ ...stockLine, quantity: { value: '0', unit: 'H87' } }] },
      'lines.0.quantity.value',
    ],
    ['a 31-character vehicle', { vehicleRef: 'V'.repeat(31) }, 'vehicleRef'],
    ['a customer name with a NUL', { customerName: 'A\u0000B' }, 'customerName'],
    [
      'a delivery note over 100 characters',
      { deliveryNoteRef: 'D'.repeat(101) },
      'deliveryNoteRef',
    ],
    ['a delivery note with a NUL', { deliveryNoteRef: 'A\u0000B' }, 'deliveryNoteRef'],
    ['a destination with a NUL', { destination: 'A\u0000B' }, 'destination'],
    [
      'a line with an unknown kind',
      { lines: [{ kind: 'crate', handlingUnitId: unitId }] },
      'lines.0.kind',
    ],
  ])('FGD-T02 TC2 refuses %s at its field', (_name, change, field) => {
    expect(failures({ ...createBody, ...change }).map((failure) => failure.path)).toContain(field);
  });

  it.each([
    ['the same unit twice', [unitLine, { ...unitLine, handlingUnitId: unitId.toUpperCase() }]],
    [
      'the same stock key twice',
      [stockLine, { ...stockLine, stockKeyId: stockKeyId.toUpperCase() }],
    ],
  ])('FGD-T02 TC2 refuses %s with the repeated-line message', (_name, lines) => {
    expect(failures({ ...createBody, lines }).map((failure) => failure.message)).toEqual([
      dispatchMessages.lineRepeated,
    ]);
  });

  it('FGD-T02 TC3 accepts a sheet before and after gate-out', () => {
    expect(dispatchSheetSchema.safeParse(readySheet).success).toBe(true);
    const shipped = {
      ...readySheet,
      status: 'shipped',
      shipped: { at: '2026-12-21T06:00:00.000Z', by: person, movementIds: [unitId, otherId] },
    };
    expect(dispatchSheetSchema.safeParse(shipped).success).toBe(true);
    expect(dispatchSheetSchema.safeParse({ ...readySheet, status: 'cancelled' }).success).toBe(
      true,
    );
  });

  it('FGD-T02 TC3 refuses a status of released and a gate-out with three movements', () => {
    expect(dispatchSheetSchema.safeParse({ ...readySheet, status: 'released' }).success).toBe(
      false,
    );
    const result = {
      commandId,
      dispatchId: otherId,
      shipMovementIds: [unitId, otherId, stockKeyId],
      shippedAt: '2026-12-21T06:00:00.000Z',
    };
    expect(dispatchGateOutResultSchema.safeParse(result).success).toBe(false);
  });

  it('FGD-T02 TC3 reads a scanned pass code with capitals and spaces as lower case', () => {
    expect(dispatchPassCode.parse(` ${passCode.toUpperCase()} `)).toBe(passCode);
    expect(dispatchPassCode.safeParse('gp-3f2b8c1e-5d4a-4b7c-9e1f-0a2b3c4d5e6f').success).toBe(
      false,
    );
  });

  it('FGD-T02 TC4 accepts a lookup that finds no dispatch', () => {
    expect(dispatchLookupSchema.safeParse({ dispatch: null }).success).toBe(true);
  });

  it('#2276 TC5 asks for the ready dispatches of one stock key and refuses a missing or malformed one', () => {
    expect(readyDispatchesQuerySchema.parse({ stockKeyId })).toEqual({ stockKeyId });
    expect(readyDispatchesQuerySchema.safeParse({}).success).toBe(false);
    expect(readyDispatchesQuerySchema.safeParse({ stockKeyId: 'FG-01' }).success).toBe(false);
  });

  it('FGD-T06 TC3 names the refusals for too many keys and too precise a quantity', () => {
    expect(dispatchErrors.tooManyKeys.code).toBe('dispatch_too_many_keys');
    expect(dispatchErrors.tooManyKeys.message).toContain('500');
    expect(dispatchErrors.quantityTooPrecise.code).toBe('quantity_too_precise');
    expect(dispatchErrors.quantityTooPrecise.message.length).toBeGreaterThan(0);
  });

  it('#980 TC1 reads a cancel with its version and a trimmed reason, and refuses a blank reason or no version', () => {
    const cancel = {
      commandId,
      businessDate: '2026-12-21',
      dispatchId: otherId,
      expectedVersion: 1,
      reason: '  Wrong customer ',
    };

    expect(cancelDispatchSchema.parse(cancel).reason).toBe('Wrong customer');
    expect(cancelDispatchSchema.safeParse({ ...cancel, reason: '   ' }).success).toBe(false);
    expect(cancelDispatchSchema.safeParse({ ...cancel, expectedVersion: 0 }).success).toBe(false);
    expect(cancelDispatchSchema.safeParse({ ...cancel, expectedVersion: undefined }).success).toBe(
      false,
    );
  });

  it('#980 TC4 names the refusal for a cancelled dispatch', () => {
    expect(dispatchErrors.dispatchCancelled.code).toBe('dispatch_cancelled');
  });
});
