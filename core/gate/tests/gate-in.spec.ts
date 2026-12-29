import { gateCommandErrors, gateVisitDetailsSchema, recordGateInSchema } from '@loomtiq/contracts';
import { payloadHash, WriteError, type CommandSession } from '@loomtiq/write';
import { recordGateInCommand } from '../application/gate-in';
import { detailAuditFields } from '../application/gate-in-details';
import type { ExpectedReceiptRecord, GatePorts } from '../application/ports';
import { insertGateVisit } from '../infra/gate-visit-repository';
import { EXPECTED_RECEIPT_ON_SITE_INDEX } from '../infra/schema';

vi.mock('../infra/gate-visit-repository', () => ({
  insertGateVisit: vi.fn(),
  findOnSiteReceiptLinksOfVehicle: vi.fn(() => Promise.resolve([])),
}));

vi.mock('../infra/dock-slot-repository', () => ({
  lockBookedSlotsOfReceipts: vi.fn(() => Promise.resolve([])),
}));

vi.mock('../infra/gate-stop-repository', () => ({
  findOpenStopLinks: vi.fn(() => Promise.resolve([])),
}));

const branchId = '0199b2a0-7c31-7abc-8def-0000000000b1';
const otherBranchId = '0199b2a0-7c31-7abc-8def-0000000000b2';
const tenantId = '0199b2a0-7c31-7abc-8def-0000000000a1';
const userId = '0199b2a0-7c31-7abc-8def-0000000000a2';
const visitId = '0199b2a0-7c31-7abc-8def-0000000000c1';
const receiptId = '0199b2a0-7c31-7abc-8def-000000000010';
const serverInstant = new Date('2026-12-07T04:30:00.000Z');

const body = {
  commandId: '0199b2a0-7c31-7abc-8def-000000000001',
  businessDate: '2026-12-07',
  vehicleRef: 'TRK-4471',
  driverName: 'Ravi',
  expectedReceiptIds: [receiptId],
};

/** Ports that know only the receipts given; the command never reads a table when they refuse. */
function portsKnowing(...records: ExpectedReceiptRecord[]): GatePorts {
  return {
    lookupExpectedReceipts: () =>
      Promise.resolve(new Map(records.map((record) => [record.id, record]))),
  };
}

const submitted = { id: receiptId, number: 'ER-1', status: 'submitted', branchId };

function sessionOf(input: unknown): CommandSession<ReturnType<typeof recordGateInSchema.parse>> {
  return {
    // The ports are fake and the repository is mocked, so the handler never touches the database.
    tx: {} as never,
    auth: { tenantId, userId, assignment: { level: 'corporate' } },
    scope: { branchIds: [branchId], companyIds: [] },
    actor: { type: 'user', id: userId, label: 'guard@example.test' },
    input: recordGateInSchema.parse(input),
    stamp: { tenantId, actorId: userId, at: serverInstant, version: 1 },
    changeSetId: '0199b2a0-7c31-7abc-8def-0000000000d1',
    executeNested: () => Promise.reject(new Error('gate-in runs no nested command')),
  };
}

async function refusalOf(ports: GatePorts, sent: object = body): Promise<WriteError> {
  const command = recordGateInCommand({ branchId, ports });
  try {
    await command.handle(sessionOf(sent));
  } catch (error) {
    if (error instanceof WriteError) {
      return error;
    }
    throw error;
  }
  throw new Error('the gate-in was not refused');
}

describe('record gate-in command', () => {
  beforeEach(() => {
    vi.mocked(insertGateVisit).mockReset();
  });

  it('#116 TC12 carries no instant in its schema, and the result uses the server stamp', async () => {
    vi.mocked(insertGateVisit).mockResolvedValue(visitId);
    const command = recordGateInCommand({ branchId, ports: portsKnowing(submitted) });
    const clientInstant = '2020-01-01T00:00:00.000Z';
    const input = { ...body, gateInAt: clientInstant, gateOutAt: clientInstant };

    const { result } = await command.handle(sessionOf(input));

    expect(recordGateInSchema.parse(input)).not.toHaveProperty('gateInAt');
    expect(vi.mocked(insertGateVisit).mock.calls[0]?.[1].stamp.at).toBe(serverInstant);
    expect(result).toEqual({
      commandId: body.commandId,
      gateVisitId: visitId,
      gateInAt: serverInstant.toISOString(),
      gateOutAt: null,
    });
  });

  it('#723 TC1c hands the details to the insert and audits each one that was sent', async () => {
    vi.mocked(insertGateVisit).mockResolvedValue(visitId);
    const command = recordGateInCommand({ branchId, ports: portsKnowing(submitted) });
    const details = {
      sealRef: 'SEAL-77',
      grossWeight: { value: '18250.500000', unit: 'kg' },
    };

    const { auditedRows } = await command.handle(sessionOf({ ...body, details }));

    expect(vi.mocked(insertGateVisit).mock.calls[0]?.[1].details).toMatchObject(details);
    const fields = auditedRows[0]?.fields.map((field) => field.field);
    expect(fields).toEqual(expect.arrayContaining(['vehicle_ref', 'seal_ref', 'gross_weight']));
    expect(fields).not.toContain('driver_phone');
    expect(fields).not.toContain('invoice_gross_weight');
    expect(auditedRows[0]?.fields).toContainEqual({
      field: 'gross_weight',
      after: '18250.500000 kg',
    });
  });

  it('#724 TC6a audits each check with its answer and the photo ids, in the order sent', () => {
    const photoFileIds = [receiptId];
    const details = gateVisitDetailsSchema.parse({
      checks: [
        { key: 'seal_intact', passed: true },
        { key: 'vehicle_clean', passed: false },
      ],
      photoFileIds,
    });

    const fields = detailAuditFields(details);

    expect(fields).toContainEqual({
      field: 'checks',
      after: ['seal_intact: passed', 'vehicle_clean: failed'],
    });
    expect(fields).toContainEqual({ field: 'photo_file_ids', after: photoFileIds });
  });

  it('#723 TC4a audits no detail when none was sent', async () => {
    vi.mocked(insertGateVisit).mockResolvedValue(visitId);
    const command = recordGateInCommand({ branchId, ports: portsKnowing(submitted) });

    const { auditedRows } = await command.handle(sessionOf(body));

    expect(auditedRows[0]?.fields.map((field) => field.field)).toEqual([
      'vehicle_ref',
      'driver_name',
      'gate_in_at',
      'expected_receipt_ids',
    ]);
  });

  it('#116 TC2 refuses an expected receipt the port does not know, naming it', async () => {
    const refusal = await refusalOf(portsKnowing());
    expect(refusal.toBody()).toMatchObject({
      code: gateCommandErrors.expectedReceiptNotFound.code,
      message: gateCommandErrors.expectedReceiptNotFound.message,
    });
    expect(refusal.status).toBe(404);
    expect(refusal.fields?.[0]?.message).toContain(receiptId);
    expect(insertGateVisit).not.toHaveBeenCalled();
  });

  it('#116 TC3 refuses an expected receipt that is not submitted', async () => {
    const refusal = await refusalOf(portsKnowing({ ...submitted, status: 'draft' }));
    expect(refusal.toBody()).toMatchObject({
      code: gateCommandErrors.expectedReceiptNotSubmitted.code,
    });
    expect(insertGateVisit).not.toHaveBeenCalled();
  });

  it('#116 TC4 refuses an expected receipt of another branch as not found', async () => {
    const refusal = await refusalOf(portsKnowing({ ...submitted, branchId: otherBranchId }));
    expect(refusal.toBody()).toMatchObject({
      code: gateCommandErrors.expectedReceiptNotFound.code,
    });
    expect(insertGateVisit).not.toHaveBeenCalled();
  });

  it('#116 TC5 turns a unique violation on the on-site index into expected_receipt_on_site', async () => {
    const violation = Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: EXPECTED_RECEIPT_ON_SITE_INDEX,
    });
    vi.mocked(insertGateVisit).mockRejectedValue(new Error('insert failed', { cause: violation }));

    const refusal = await refusalOf(portsKnowing(submitted));

    expect(refusal.toBody()).toMatchObject({ code: gateCommandErrors.expectedReceiptOnSite.code });
    expect(refusal.status).toBe(409);
  });

  it('#116 TC5 lets any other database failure through unchanged', async () => {
    const failure = new Error('connection lost');
    vi.mocked(insertGateVisit).mockRejectedValue(failure);
    await expect(
      recordGateInCommand({ branchId, ports: portsKnowing(submitted) }).handle(sessionOf(body)),
    ).rejects.toBe(failure);
  });

  it('#2002 TC11 #2021 TC8 keeps the fingerprint of a body sent before a gate-in could name a stop or a door', async () => {
    vi.mocked(insertGateVisit).mockResolvedValue(visitId);
    const command = recordGateInCommand({ branchId, ports: portsKnowing(submitted) });

    const { auditedRows } = await command.handle(sessionOf(body));

    expect(auditedRows.map((row) => row.entity)).toEqual(['gate_visit']);
    expect(vi.mocked(insertGateVisit).mock.calls[0]?.[1].gateStopId).toBeNull();
    const oldContent = { ...body, details: gateVisitDetailsSchema.parse({}) };
    expect(payloadHash(recordGateInSchema.parse(body))).toBe(payloadHash(oldContent));
  });
});
