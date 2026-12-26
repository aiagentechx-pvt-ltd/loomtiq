import {
  gateCommandErrors,
  gateVisitDetailsInputSchema,
  recordGateInSchema,
  recordGateOutSchema,
} from '../src/gate-visit-commands';
import { gateMessages, gateVisitSchema } from '../src/gate-visit';

const commandId = '0199b2a0-7c31-7abc-8def-000000000001';
const receiptId = '0199b2a0-7c31-7abc-8def-000000000010';
const businessDate = '2026-12-07';

const idAt = (index: number) => `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`;

const gateIn = {
  commandId,
  businessDate,
  vehicleRef: 'KA01AB1234',
  driverName: 'Ravi',
  expectedReceiptIds: [receiptId],
};

const person = { id: idAt(2), name: 'Guard' };
const visit = {
  id: idAt(3),
  vehicleRef: 'KA01AB1234',
  driverName: 'Ravi',
  gateInAt: '2026-12-07T04:30:00.000Z',
  gateOutAt: null,
  recordedBy: person,
  expectedReceipts: [{ id: receiptId, number: 'ER-1' }],
};

const failedPaths = (input: unknown) => {
  const result = recordGateInSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

describe('gate visit contract', () => {
  it('#112 TC1 refuses an empty or over-long vehicle and driver, naming the field', () => {
    expect(failedPaths({ ...gateIn, vehicleRef: '  ' })).toContain('vehicleRef');
    expect(failedPaths({ ...gateIn, vehicleRef: 'V'.repeat(31) })).toContain('vehicleRef');
    expect(failedPaths({ ...gateIn, driverName: '' })).toContain('driverName');
    expect(failedPaths({ ...gateIn, driverName: 'D'.repeat(81) })).toContain('driverName');
  });

  it('#112 TC2 refuses zero, eleven and repeated expected receipt ids', () => {
    const eleven = Array.from({ length: 11 }, (_, index) => idAt(index + 100));
    expect(failedPaths({ ...gateIn, expectedReceiptIds: [] })).toContain('expectedReceiptIds');
    expect(failedPaths({ ...gateIn, expectedReceiptIds: eleven })).toContain('expectedReceiptIds');
    expect(failedPaths({ ...gateIn, expectedReceiptIds: [receiptId, receiptId] })).toContain(
      'expectedReceiptIds',
    );
  });

  it('#112 TC3 trims the text and carries no instant', () => {
    const parsed = recordGateInSchema.parse({
      ...gateIn,
      vehicleRef: ' KA01AB1234 ',
      driverName: ' Ravi ',
      gateInAt: '2026-01-01T00:00:00.000Z',
    });
    expect(parsed.vehicleRef).toBe('KA01AB1234');
    expect(parsed.driverName).toBe('Ravi');
    expect(parsed).not.toHaveProperty('gateInAt');
  });

  it('#112 TC4 refuses a gate-out without a visit id', () => {
    expect(recordGateOutSchema.safeParse({ commandId, businessDate }).success).toBe(false);
    expect(
      recordGateOutSchema.safeParse({ commandId, businessDate, gateVisitId: idAt(3) }).success,
    ).toBe(true);
  });

  it('#112 TC5 reads a visit still on site and refuses a non-ISO instant', () => {
    expect(gateVisitSchema.safeParse(visit).success).toBe(true);
    expect(gateVisitSchema.safeParse({ ...visit, gateInAt: '7 Dec 2026' }).success).toBe(false);
  });

  it('#112 TC6 exports the five error codes', () => {
    expect(Object.values(gateCommandErrors).map((error) => error.code)).toEqual([
      'expected_receipt_not_found',
      'expected_receipt_not_submitted',
      'expected_receipt_on_site',
      'gate_visit_not_found',
      'gate_visit_already_out',
    ]);
  });
});

const emptyDetails = {
  driverPhone: null,
  containerRef: null,
  sealRef: null,
  invoiceRef: null,
  deliveryNoteRef: null,
  grossWeight: null,
  invoiceGrossWeight: null,
  checks: [],
  photoFileIds: [],
};

const messagesOf = (input: unknown) => {
  const result = recordGateInSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

const withDetails = (details: unknown) => ({ ...gateIn, details });

describe('gate visit details contract', () => {
  it('#722 TC1 reads the old gate-in payload with every detail empty', () => {
    expect(recordGateInSchema.parse(gateIn).details).toEqual(emptyDetails);
    expect(gateVisitDetailsInputSchema.parse({})).toEqual(emptyDetails);
  });

  it('#722 TC2 refuses a blank or over-long reference, naming the field', () => {
    expect(failedPaths(withDetails({ sealRef: 'S'.repeat(41) }))).toContain('details.sealRef');
    expect(failedPaths(withDetails({ sealRef: '  ' }))).toContain('details.sealRef');
    expect(failedPaths(withDetails({ driverPhone: 'P'.repeat(31) }))).toContain(
      'details.driverPhone',
    );
    for (const field of ['containerRef', 'invoiceRef', 'deliveryNoteRef']) {
      expect(failedPaths(withDetails({ [field]: 'R'.repeat(41) }))).toContain(`details.${field}`);
      expect(failedPaths(withDetails({ [field]: '  ' }))).toContain(`details.${field}`);
    }
    expect(recordGateInSchema.safeParse(withDetails({ sealRef: 'S'.repeat(40) })).success).toBe(
      true,
    );
  });

  it('#722 TC3 refuses a zero, negative or unitless gross weight', () => {
    const weight = (grossWeight: unknown) => failedPaths(withDetails({ grossWeight }));
    expect(weight({ value: '0', unit: 'kg' })).toContain('details.grossWeight.value');
    expect(weight({ value: '-1', unit: 'kg' })).toContain('details.grossWeight.value');
    expect(weight({ value: '5' })).toContain('details.grossWeight.unit');
    expect(weight({ value: '0.000000', unit: 'kg' })).toContain('details.grossWeight.value');
    const invoiceWeight = (invoiceGrossWeight: unknown) =>
      failedPaths(withDetails({ invoiceGrossWeight }));
    expect(invoiceWeight({ value: '0', unit: 'kg' })).toContain('details.invoiceGrossWeight.value');
    expect(invoiceWeight({ value: '-1', unit: 'kg' })).toContain(
      'details.invoiceGrossWeight.value',
    );
    expect(invoiceWeight({ value: '5' })).toContain('details.invoiceGrossWeight.unit');
    const kept = recordGateInSchema.parse(
      withDetails({ grossWeight: { value: '12.5', unit: 'kg' } }),
    );
    expect(kept.details.grossWeight).toEqual({ value: '12.5', unit: 'kg' });
  });

  it('#722 TC4 refuses a repeated or unknown security check', () => {
    const repeated = [
      { key: 'seal_intact', passed: true },
      { key: 'seal_intact', passed: false },
    ];
    expect(messagesOf(withDetails({ checks: repeated }))).toContain(gateMessages.checkRepeated);
    expect(failedPaths(withDetails({ checks: [{ key: 'x', passed: true }] }))).toContain(
      'details.checks.0.key',
    );
    expect(
      recordGateInSchema.safeParse(withDetails({ checks: [{ key: 'seal_intact', passed: false }] }))
        .success,
    ).toBe(true);
  });

  it('#722 TC5 refuses eleven photo ids and accepts ten', () => {
    const photos = (count: number) =>
      withDetails({ photoFileIds: Array.from({ length: count }, (_, index) => idAt(index + 200)) });
    expect(failedPaths(photos(11))).toContain('details.photoFileIds');
    expect(messagesOf(withDetails({ photoFileIds: [idAt(200), idAt(200)] }))).toContain(
      gateMessages.photoRepeated,
    );
    expect(recordGateInSchema.safeParse(photos(10)).success).toBe(true);
  });

  it('#722 TC6 reads a visit with and without details', () => {
    const full = {
      driverPhone: '9000000000',
      containerRef: 'C-1',
      sealRef: 'S-1',
      invoiceRef: 'I-1',
      deliveryNoteRef: 'D-1',
      grossWeight: { value: '100', unit: 'kg' },
      invoiceGrossWeight: { value: '99.5', unit: 'kg' },
      checks: [{ key: 'seal_intact', passed: true }],
      photoFileIds: [idAt(300)],
    };
    expect(gateVisitSchema.parse(visit)).toEqual({ ...visit, stop: null, dockDoor: null });
    expect(gateVisitSchema.parse({ ...visit, details: full })).toEqual({
      ...visit,
      details: full,
      stop: null,
      dockDoor: null,
    });
  });

  it('#722 TC8 refuses a NUL character in any gate text', () => {
    const nul = 'AB\u0000C';
    expect(failedPaths({ ...gateIn, vehicleRef: nul })).toContain('vehicleRef');
    expect(failedPaths({ ...gateIn, driverName: nul })).toContain('driverName');
    expect(messagesOf(withDetails({ sealRef: nul }))).toContain(gateMessages.textHasNul);
  });
});

describe('a gate-in that lets a held vehicle in', () => {
  it('#1993 TC4 keeps an old gate-in body free of the new fields', () => {
    expect(Object.keys(recordGateInSchema.parse(gateIn))).toEqual([
      ...Object.keys(gateIn),
      'details',
    ]);
  });

  it('#1993 TC5 keeps the stop and the note, and refuses a long note', () => {
    const letIn = { ...gateIn, gateStopId: idAt(4), letInNote: 'Papers came by courier.' };
    expect(recordGateInSchema.parse(letIn)).toMatchObject({
      gateStopId: idAt(4),
      letInNote: 'Papers came by courier.',
    });
    expect(failedPaths({ ...letIn, letInNote: 'n'.repeat(501) })).toEqual(['letInNote']);
  });

  it('#1993 TC8 reads a visit without a stop as null, and a stop only with its held time', () => {
    const stop = {
      id: idAt(4),
      reasonCode: 'papers_missing',
      stoppedAt: '2026-12-07T03:48:00.000Z',
      heldSeconds: 2520,
    };
    expect(gateVisitSchema.parse(visit).stop).toBeNull();
    expect(gateVisitSchema.parse({ ...visit, stop }).stop).toEqual(stop);
    const { heldSeconds: _missing, ...withoutHeldTime } = stop;
    expect(gateVisitSchema.safeParse({ ...visit, stop: withoutHeldTime }).success).toBe(false);
  });
});

describe('the dock door of a visit', () => {
  it('#2016 TC3 keeps an old gate-in body free of the door, and keeps a door that is named', () => {
    expect(recordGateInSchema.parse(gateIn)).not.toHaveProperty('dockDoorId');
    expect(recordGateInSchema.parse({ ...gateIn, dockDoorId: idAt(5) }).dockDoorId).toBe(idAt(5));
  });

  it('#2016 TC4 reads a visit without a door as null, and a door only with its instant', () => {
    const dockDoor = { id: idAt(5), code: 'DOCK-1', name: 'Dock 1' };
    const assignedAt = '2026-12-07T04:35:00.000Z';
    expect(gateVisitSchema.parse(visit).dockDoor).toBeNull();
    expect(gateVisitSchema.safeParse({ ...visit, dockDoor }).success).toBe(false);
    expect(
      gateVisitSchema.parse({ ...visit, dockDoor: { ...dockDoor, assignedAt } }).dockDoor,
    ).toEqual({ ...dockDoor, assignedAt });
  });
});
