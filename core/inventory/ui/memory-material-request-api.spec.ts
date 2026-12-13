import { describe, expect, it } from 'vitest';
import {
  allocationErrors,
  materialRequestErrors,
  materialRequestMessages,
} from '@loomtiq/contracts';
import { InventoryCommandFailure } from './http-inventory-command-api';
import { MemoryMaterialRequestApi } from './memory-material-request-api';
import { materialRequestSample, materialRequestSampleId } from './material-request-sample';

const [firstRequest, secondRequest] = materialRequestSample.requests;
const requestId = firstRequest?.materialRequestId ?? '';
const itemALineId = firstRequest?.lines[0]?.lineId ?? '';
const itemBLineId = firstRequest?.lines[1]?.lineId ?? '';
const waitingLineId = secondRequest?.lines[0]?.lineId ?? '';
const shortLineId = secondRequest?.lines[1]?.lineId ?? '';
const commandId = '0199b2a0-7c31-7abc-8def-000000000001';
const businessDate = '2026-12-11';

function rowFor(rows: { requestLineId: string }[], requestLineId: string) {
  return rows.find((row) => row.requestLineId === requestLineId);
}

describe('memory material request api', () => {
  it('MRI-T14 TC4 shows each line as covered, waiting on inspection or short', async () => {
    const api = new MemoryMaterialRequestApi();
    const board = await api.board({ window: 'next_7_days', pageSize: 10 });
    expect(rowFor(board.rows, itemALineId)).toMatchObject({
      coverage: 'can_allocate',
      availableToAllocate: { value: '10', unit: 'MTR' },
    });
    expect(rowFor(board.rows, waitingLineId)).toMatchObject({
      coverage: 'waiting_on_inspection',
      availableToAllocate: { value: '2', unit: 'PCE' },
      waitingOnInspection: { value: '3', unit: 'PCE' },
    });
    expect(rowFor(board.rows, shortLineId)).toMatchObject({
      coverage: 'short',
      gap: { value: '14', unit: 'MTR' },
    });
    expect(await api.boardSummary('next_7_days')).toEqual({
      businessDate,
      linesInWindow: 4,
      fullyCovered: 2,
      coveredAfterInspection: 1,
      short: 1,
    });
  });

  it('MRI-T14 TC4 takes the oldest stock first and moves the board and the request on allocate', async () => {
    const api = new MemoryMaterialRequestApi();
    const proposal = await api.proposal({ requestLineIds: [itemALineId] });
    expect(proposal.lines[0]?.taken.map((taken) => taken.quantity.value)).toEqual(['10']);

    const allocated = await api.allocate({
      commandId,
      businessDate,
      requestLineIds: [itemALineId],
    });
    expect(allocated.lines[0]?.short.value).toBe('0');
    expect((await api.request(requestId))?.lines[0]?.allocated.value).toBe('10');
    expect((await api.reservations(requestId)).rows).toHaveLength(1);
    const board = await api.board({ window: 'next_7_days', pageSize: 10 });
    expect(rowFor(board.rows, itemALineId)).toMatchObject({ coverage: 'allocated' });
    expect(rowFor(board.rows, shortLineId)).toMatchObject({
      availableToAllocate: { value: '6', unit: 'MTR' },
    });
  });

  it('MRI-T14 TC4 closes the request after issue and refuses a second issue', async () => {
    const api = new MemoryMaterialRequestApi();
    await api.allocate({ commandId, businessDate, requestLineIds: [itemALineId, itemBLineId] });
    const [itemAHold, itemBHold] = (await api.reservations(requestId)).rows;
    const lines = [itemAHold, itemBHold].map((hold) => ({
      reservationId: hold?.reservationId ?? '',
      quantity: hold?.reserved ?? { value: '0', unit: 'NAR' },
    }));

    const partial = await api.issue({
      commandId,
      businessDate,
      materialRequestId: requestId,
      lines: [
        { reservationId: lines[0]?.reservationId ?? '', quantity: { value: '4', unit: 'MTR' } },
      ],
    });
    expect(partial.requestState).toBe('open');
    expect((await api.request(requestId))?.lines[0]).toMatchObject({
      issued: { value: '4', unit: 'MTR' },
      open: { value: '6', unit: 'MTR' },
      allocated: { value: '6', unit: 'MTR' },
    });

    const rest = await api.issue({
      commandId,
      businessDate,
      materialRequestId: requestId,
      lines: [
        { reservationId: lines[0]?.reservationId ?? '', quantity: { value: '6', unit: 'MTR' } },
        ...lines.slice(1),
      ],
    });
    expect(rest.requestState).toBe('closed');
    expect((await api.request(requestId))?.state).toBe('closed');
    const refused = await api
      .issue({ commandId, businessDate, materialRequestId: requestId, lines })
      .catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(InventoryCommandFailure);
    expect(refused).toMatchObject({ code: materialRequestErrors.requestNotOpen.code });
  });

  it('MRI-T14 TC4 refuses an issue above the reservation and gives stock back on release', async () => {
    const api = new MemoryMaterialRequestApi();
    await api.allocate({ commandId, businessDate, requestLineIds: [itemALineId] });
    const reservationId = (await api.reservations(requestId)).rows[0]?.reservationId ?? '';
    const tooMuch = await api
      .issue({
        commandId,
        businessDate,
        materialRequestId: requestId,
        lines: [{ reservationId, quantity: { value: '11', unit: 'MTR' } }],
      })
      .catch((error: unknown) => error);
    expect(tooMuch).toMatchObject({ code: allocationErrors.issueExceedsReservation.code });

    await api.release({ commandId, reasonCode: 'plan_changed', reservationIds: [reservationId] });
    expect((await api.request(requestId))?.lines[0]?.allocated.value).toBe('0');
    expect((await api.reservations(requestId)).rows[0]?.state).toBe('released');
    const again = await api
      .release({ commandId, reasonCode: 'plan_changed', reservationIds: [reservationId] })
      .catch((error: unknown) => error);
    expect(again).toMatchObject({ code: allocationErrors.reservationNotOpen.code });
  });

  const raiseBody = {
    commandId,
    businessDate,
    forDocument: null,
    neededBy: '2026-12-12',
    toLocationId: materialRequestSampleId('location', 9),
    lines: [
      {
        itemId: materialRequestSample.items[0]?.itemId ?? '',
        variantId: null,
        quantity: { value: '5', unit: 'MTR' },
      },
    ],
  };

  it('INS-T04 TC1 numbers each raised request after the last', async () => {
    const api = new MemoryMaterialRequestApi();

    expect((await api.raise(raiseBody)).number).toBe('MR-00003');
    expect((await api.raise(raiseBody)).number).toBe('MR-00004');
  });

  it('INS-T04 TC1 refuses a raise the contract refuses, with its message', async () => {
    const api = new MemoryMaterialRequestApi();

    const refused = await api
      .raise({ ...raiseBody, neededBy: '2026-12-10' })
      .catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(InventoryCommandFailure);
    expect(refused).toMatchObject({
      message: materialRequestMessages.neededByBeforeRaised,
      field: 'neededBy',
    });
  });

  it('INS-T04 TC1 finds items by code or name, in any case, a page at a time', async () => {
    const api = new MemoryMaterialRequestApi();
    const codesFor = async (search: string) =>
      (await api.requestableItems({ search, pageSize: 10 })).rows.map((row) => row.code);

    expect(await codesFor('ITEM B')).toEqual(['ITEM-B']);
    expect(await codesFor('item-a')).toEqual(['ITEM-A']);
    expect(await codesFor('nothing')).toEqual([]);
    expect((await api.requestableItems({ pageSize: 1 })).nextPageToken).toBe('1');
  });
});
