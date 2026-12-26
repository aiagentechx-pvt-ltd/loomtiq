import { describe, expect, it } from 'vitest';
import { holdVehicleSchema, recordGateInSchema } from '@loomtiq/contracts';
import { createGateSample, gateSampleIds } from './gate-sample';
import { MemoryGateApi } from './memory-gate-api';

const commandId = '0199b2a0-7c31-7abc-8def-000000000090';

function gateIn(sealRef: string | null, details: object = {}) {
  return recordGateInSchema.parse({
    commandId,
    businessDate: '2026-12-01',
    vehicleRef: 'TRK-1',
    driverName: 'Driver',
    expectedReceiptIds: [createGateSample().choice.expectedReceiptId],
    details: { sealRef, grossWeight: { value: '14820', unit: 'KGM' }, ...details },
  });
}

describe('memory gate api', () => {
  it('#745 TC4 the total counts every visit on site, whatever the page size', async () => {
    const sample = createGateSample();
    const second = { ...sample.choice, expectedReceiptId: gateSampleIds.expectedReceiptOther };
    const api = new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice, second] });
    await api.recordGateIn({ ...gateIn(null), expectedReceiptIds: [second.expectedReceiptId] });

    const page = await api.onSite({ pageSize: 1 });

    expect(page.rows).toHaveLength(1);
    expect(page.total).toBe(2);
  });

  it('#727 TC10 stores the details and replays the same id and payload', async () => {
    const api = new MemoryGateApi();
    const first = await api.recordGateIn(gateIn('SL-220931'));
    const replay = await api.recordGateIn(gateIn('SL-220931'));

    expect(replay).toEqual(first);
    const { rows } = await api.onSite();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.details).toMatchObject({
      sealRef: 'SL-220931',
      invoiceRef: null,
      grossWeight: { value: '14820.000000', unit: 'KGM' },
    });
  });

  it('#727 TC10 refuses the same id with another seal as idempotency_conflict', async () => {
    const api = new MemoryGateApi();
    await api.recordGateIn(gateIn('SL-220931'));
    const refused = await api.recordGateIn(gateIn('SL-1'));

    expect(refused).toMatchObject({ ok: false, failure: { code: 'idempotency_conflict' } });
  });

  it('#728 TC6 stores the checks and photo ids, and refuses the same id with other checks', async () => {
    const api = new MemoryGateApi();
    const checks = [{ key: 'seal_intact', passed: true }];
    const photoFileIds = [gateSampleIds.guard];
    await api.recordGateIn(gateIn(null, { checks, photoFileIds }));

    const { rows } = await api.onSite();
    expect(rows[0]?.details).toMatchObject({ checks, photoFileIds });
    const other = gateIn(null, { checks: [{ key: 'seal_intact', passed: false }], photoFileIds });
    expect(await api.recordGateIn(other)).toMatchObject({
      ok: false,
      failure: { code: 'idempotency_conflict' },
    });
    expect(await api.recordGateIn(gateIn(null, { checks, photoFileIds }))).toMatchObject({
      ok: true,
    });
  });
});

const receiptId = gateSampleIds.expectedReceipt;

let commandCount = 0;

/** A new command id for each intent, as the screen makes one. */
function newId(): string {
  commandCount += 1;
  return `0199b2a0-7c31-7abc-8def-9${String(commandCount).padStart(11, '0')}`;
}

function hold(changes: object = {}) {
  return holdVehicleSchema.parse({
    commandId: newId(),
    businessDate: '2026-12-01',
    vehicleRef: 'TRK-5120',
    driverName: 'Imran S',
    expectedReceiptIds: [receiptId],
    reasonCode: 'papers_missing',
    ...changes,
  });
}

function turnHeldAway(gateStopId: string, reasonCode = 'papers_missing') {
  return { commandId: newId(), businessDate: '2026-12-01', gateStopId, reasonCode };
}

function gateInFrom(gateStopId?: string) {
  return { ...gateIn(null), commandId: newId(), gateStopId };
}

async function heldStopIdIn(api: MemoryGateApi): Promise<string> {
  const { rows } = await api.stops();
  return rows[0]?.id ?? '';
}

describe('stops of the memory gate api', () => {
  it('#2010 TC4 refuses a receipt that is held already, in a hold and in a plain gate-in', async () => {
    const api = new MemoryGateApi();
    await api.holdVehicle(hold());

    const held = { ok: false, failure: { code: 'expected_receipt_held' } };
    expect(await api.holdVehicle(hold())).toMatchObject(held);
    expect(await api.turnVehicleAway(hold())).toMatchObject(held);
    expect(await api.recordGateIn(gateInFrom())).toMatchObject(held);
    expect((await api.stops()).total).toBe(1);
  });

  it('#2010 TC4 answers the same command id once, and refuses it with another payload', async () => {
    const api = new MemoryGateApi();
    const command = hold();
    const first = await api.holdVehicle(command);

    expect(await api.holdVehicle(command)).toEqual(first);
    expect(await api.holdVehicle({ ...command, driverName: 'Another' })).toMatchObject({
      ok: false,
      failure: { code: 'idempotency_conflict' },
    });
    expect((await api.stops()).total).toBe(1);
  });

  it('#2010 TC4 refuses the command id of a hold for turning the vehicle away', async () => {
    const api = new MemoryGateApi();
    const command = hold();
    await api.holdVehicle(command);

    expect(await api.turnVehicleAway(command)).toMatchObject({
      ok: false,
      failure: { code: 'idempotency_conflict' },
    });
  });

  it('#2010 TC1 pages the held vehicles, and gives no row after one that is no longer held', async () => {
    const api = new MemoryGateApi();
    for (const vehicleRef of ['TRK-1', 'TRK-2', 'TRK-3']) {
      await api.holdVehicle(hold({ vehicleRef, expectedReceiptIds: [] }));
    }
    const first = await api.stops({ pageSize: 2 });
    const pageToken = first.nextPageToken ?? '';

    const second = await api.stops({ pageSize: 2, pageToken });
    await api.turnHeldVehicleAway(turnHeldAway(pageToken));
    const afterDecision = await api.stops({ pageSize: 2, pageToken });

    expect(first.rows.map((stop) => stop.vehicleRef)).toEqual(['TRK-3', 'TRK-2']);
    expect(second).toMatchObject({ rows: [{ vehicleRef: 'TRK-1' }], nextPageToken: null });
    expect(afterDecision).toEqual({ rows: [], nextPageToken: null, total: 2 });
  });

  it('#2010 TC4 refuses a receipt that is unknown or on site', async () => {
    const api = new MemoryGateApi({ withSampleVisit: true });

    expect(await api.holdVehicle(hold())).toMatchObject({
      failure: { code: 'expected_receipt_on_site' },
    });
    expect(
      await api.holdVehicle(hold({ expectedReceiptIds: [gateSampleIds.guard] })),
    ).toMatchObject({ failure: { code: 'expected_receipt_not_found' } });
  });

  it('#2010 TC5 turns a held vehicle away once', async () => {
    const api = new MemoryGateApi({ withSampleStop: true });
    const first = await api.turnHeldVehicleAway(turnHeldAway(gateSampleIds.stop));
    const second = await api.turnHeldVehicleAway(turnHeldAway(gateSampleIds.stop));

    expect(first).toMatchObject({ ok: true, stop: { status: 'turned_away' } });
    expect(second).toMatchObject({ ok: false, failure: { code: 'gate_stop_not_held' } });
    expect((await api.stops()).total).toBe(0);
    expect((await api.stops({ status: 'turned_away' })).rows[0]?.decision?.reasonCode).toBe(
      'papers_missing',
    );
  });

  it('#2010 TC5 frees the receipt of a vehicle turned away', async () => {
    const api = new MemoryGateApi();
    await api.turnVehicleAway(hold());

    expect(await api.recordGateIn(gateInFrom())).toMatchObject({ ok: true });
  });

  it('#2010 TC6 lets a held vehicle in with the gate-in that names its stop', async () => {
    let now = new Date('2026-12-01T07:18:00.000Z');
    const api = new MemoryGateApi({ now: () => now });
    await api.holdVehicle(hold());
    const gateStopId = await heldStopIdIn(api);
    now = new Date('2026-12-01T08:00:00.000Z');

    const letIn = await api.recordGateIn({ ...gateInFrom(gateStopId), letInNote: 'Papers came.' });

    expect(letIn).toMatchObject({ ok: true });
    expect(await api.stop(gateStopId)).toMatchObject({
      status: 'let_in',
      heldSeconds: 2520,
      decision: { reasonCode: null, note: 'Papers came.' },
    });
    expect((await api.onSite()).rows[0]?.stop).toEqual({
      id: gateStopId,
      reasonCode: 'papers_missing',
      stoppedAt: '2026-12-01T07:18:00.000Z',
      heldSeconds: 2520,
    });
    expect(await api.turnHeldVehicleAway(turnHeldAway(gateStopId))).toMatchObject({
      failure: { code: 'gate_stop_not_held' },
    });
  });

  it('#2010 TC7 lists a reason that needs a note, and refuses it without one', async () => {
    const api = new MemoryGateApi();
    const reasons = await api.stopReasons();
    const withNote = reasons.find((reason) => reason.noteRequired);

    expect(reasons).toHaveLength(2);
    expect(await api.holdVehicle(hold({ reasonCode: withNote?.code }))).toMatchObject({
      failure: { code: 'stop_note_required' },
    });
    expect(await api.holdVehicle(hold({ reasonCode: 'not_listed' }))).toMatchObject({
      failure: { code: 'stop_reason_unknown' },
    });
  });
});
