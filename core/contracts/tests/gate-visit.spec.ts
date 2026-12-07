import {
  gateCommandErrors,
  recordGateInSchema,
  recordGateOutSchema,
} from '../src/gate-visit-commands';
import { gateVisitSchema } from '../src/gate-visit';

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
