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

/** Where a delivery that is not being unloaded stands. */
function standingKey(
  stage: Exclude<InboundBoardRow['stage'], 'unloading'>,
  { gateStop, arrivedAt }: InboundBoardRow,
): MessageKey {
  const stopKey = gateStop ? GATE_STOP_KEYS[gateStop.status] : undefined;
  switch (stage) {
    case 'in_review':
      return 'floor.home.scanPass.inReview';
    case 'confirmed':
      return 'floor.home.scanPass.confirmed';
    case 'part_received':
      // The rest comes with the same pass, so its vehicle can be stopped too.
      return stopKey ?? 'floor.home.scanPass.partReceived';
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
