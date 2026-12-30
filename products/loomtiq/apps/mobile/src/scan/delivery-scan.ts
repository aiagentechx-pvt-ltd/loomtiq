import {
  inboundBoardPageSchema,
  inventoryReadLimits,
  purchasingReadPaths,
  type InboundBoardRow,
} from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind, type FieldApi } from '@loomtiq/mobile-kit';
import { readPassSheet } from '../gate/read-pass-sheet';
import type { ScanOutcome } from './scan-route';

/** What keeps a vehicle that is still to be unloaded from the dock, if anything does. */
const GATE_STOP_KEYS = {
  held: 'floor.home.scanPass.held',
  turned_away: 'floor.home.scanPass.turnedAway',
  let_in: undefined,
} as const;

/**
 * True when the vehicle with the rest has come in: its gate-in is newer than the start of the part
 * received last. It is not compared with the confirm, because the next vehicle can come in while that
 * part is in review.
 */
function hasNextVehicleArrived({ arrivedAt, receivingStartedAt }: InboundBoardRow): boolean {
  if (arrivedAt === null || receivingStartedAt === null) return false;
  return Date.parse(arrivedAt) > Date.parse(receivingStartedAt);
}

/** Where a delivery that is not being unloaded stands. */
function standingKey(
  stage: Exclude<InboundBoardRow['stage'], 'unloading'>,
  row: InboundBoardRow,
): MessageKey {
  const { gateStop, arrivedAt } = row;
  const stopKey = gateStop ? GATE_STOP_KEYS[gateStop.status] : undefined;
  switch (stage) {
    case 'in_review':
      return 'floor.home.scanPass.inReview';
    case 'confirmed':
      return 'floor.home.scanPass.confirmed';
    case 'part_received':
      // The rest comes with the same pass, so its vehicle can be stopped too.
      if (stopKey !== undefined) return stopKey;
      return hasNextVehicleArrived(row)
        ? 'floor.home.scanPass.restArrived'
        : 'floor.home.scanPass.partReceived';
    case 'expected':
      if (stopKey !== undefined) return stopKey;
      return arrivedAt === null ? 'floor.home.scanPass.expected' : 'floor.home.scanPass.arrived';
  }
}

/** The delivery's row on the inbound board, which says how far its receiving is. */
async function boardRowOf(api: FieldApi, receipt: { id: string; number: string }) {
  const search = encodeURIComponent(receipt.number);
  const path = `${purchasingReadPaths.inboundBoard}?search=${search}&pageSize=${inventoryReadLimits.pageSizeMax}`;
  const { rows } = await api.read(path, inboundBoardPageSchema);
  return rows.find(({ expectedReceiptId }) => expectedReceiptId === receipt.id);
}

async function deliveryOutcome(api: FieldApi, passCode: string): Promise<ScanOutcome> {
  const sheet = await readPassSheet(api, passCode);
  if (sheet === undefined) return { kind: 'none' };
  const { id, number, status } = sheet.expectedReceipt;
  if (number === null) throw new Error(`Expected receipt ${id} has a gate pass but no number.`);
  const refused = (messageKey: MessageKey): ScanOutcome => ({
    kind: 'refused',
    messageKey,
    values: { number },
  });
  if (status === 'voided') return refused('floor.home.scanPass.cancelled');
  const row = await boardRowOf(api, { id, number });
  if (row === undefined) return refused('floor.home.scanPass.notListed');
  const { stage, goodsReceiptId } = row;
  if (stage !== 'unloading') return refused(standingKey(stage, row));
  return goodsReceiptId === null
    ? refused('floor.receive.off.noReceipt')
    : { kind: 'open', route: { name: 'receiving', goodsReceiptId } };
}

/** What scanning a delivery's gate pass does: receiving opens while it is unloaded, else the scan says where it stands. */
export async function routeForGatePass(api: FieldApi, passCode: string): Promise<ScanOutcome> {
  try {
    return await deliveryOutcome(api, passCode);
  } catch (error) {
    const isForbidden =
      error instanceof FieldApiError && error.kind === FieldApiErrorKind.forbidden;
    if (isForbidden) return { kind: 'refused', messageKey: 'floor.receive.forbidden' };
    throw error;
  }
}
