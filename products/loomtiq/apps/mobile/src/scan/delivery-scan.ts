import {
  gatePassPaths,
  gatePassSheetSchema,
  inboundBoardPageSchema,
  inventoryReadLimits,
  purchasingReadPaths,
  type InboundBoardRow,
} from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind, type FieldApi } from '@loomtiq/mobile-kit';
import type { ScanOutcome } from './scan-route';

/** Where a delivery that cannot be received now stands; undefined while it is being unloaded. */
function standingKey({ stage, gateStop, arrivedAt }: InboundBoardRow): MessageKey | undefined {
  switch (stage) {
    case 'unloading':
      return undefined;
    case 'in_review':
      return 'floor.home.scanPass.inReview';
    case 'part_received':
      return 'floor.home.scanPass.partReceived';
    case 'confirmed':
      return 'floor.home.scanPass.confirmed';
    case 'expected':
      if (gateStop?.status === 'held') return 'floor.home.scanPass.held';
      if (gateStop?.status === 'turned_away') return 'floor.home.scanPass.turnedAway';
      return arrivedAt === null ? 'floor.home.scanPass.expected' : 'floor.home.scanPass.onSite';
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
  const path = `${gatePassPaths.lookup}?code=${encodeURIComponent(passCode)}`;
  const { expectedReceipt } = await api.read(path, gatePassSheetSchema);
  const { id, number } = expectedReceipt;
  // Only a submitted receipt gets a pass, and it has its number by then.
  if (number === null) return { kind: 'none' };
  const row = await boardRowOf(api, { id, number });
  if (row === undefined) {
    return { kind: 'stands', messageKey: 'floor.home.scanPass.notListed', number };
  }
  const messageKey = standingKey(row);
  if (messageKey !== undefined) return { kind: 'stands', messageKey, number };
  const { goodsReceiptId } = row;
  return goodsReceiptId === null
    ? { kind: 'stands', messageKey: 'floor.receive.off.noReceipt', number }
    : { kind: 'open', route: { name: 'receiving', goodsReceiptId } };
}

/** What scanning a delivery's gate pass does: receiving opens while it is unloaded, else the scan says where it stands. */
export async function routeForGatePass(api: FieldApi, passCode: string): Promise<ScanOutcome> {
  try {
    return await deliveryOutcome(api, passCode);
  } catch (error) {
    const isUnknown = error instanceof FieldApiError && error.kind === FieldApiErrorKind.notFound;
    if (isUnknown) return { kind: 'none' };
    throw error;
  }
}
