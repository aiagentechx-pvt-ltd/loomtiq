import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { readInboundBoard } from '../../application/read-board';
import { confirmGoodsReceiptCommand, saveGoodsReceiptDraftCommand } from '../../index';
import { findProgressOf } from '../../infra/line-progress-repository';
import { expectedReceipt } from '../../infra/schema';
import {
  ALL_KEYS,
  callerWith,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  optionsFor,
  readAs,
  readerFor,
} from './command-fixture';
import type { FakeInventory } from './fake-inventory';
import { countedLines, placeOrderOf, submitExpected, type Parties } from './receiving-fixture';

type HostExtras = NonNullable<Parameters<typeof optionsFor>[2]>;

/** A shortage of a count and what is decided about it. */
interface Short {
  quantity: string;
  disposition: 'keep_open' | 'claim' | 'accept';
}

/** The keys of a clerk, who may not approve what is beyond the tolerance. */
export const withoutApprove = ALL_KEYS.filter((key) => !key.endsWith('goods-receipt.approve'));

/** Someone other than the user who saves the drafts. */
export function approver() {
  const user = home().tenant.users.company[0];
  if (!user) {
    throw new Error('the fixture needs a company user');
  }
  return user;
}

export interface CountedLine {
  orderLineId: string;
  counted: string;
  shorts?: readonly Short[];
  /** Goods above the expected quantity, all accepted. */
  excess?: string;
  /** Goods above the expected quantity, all sent back. */
  returned?: string;
  /** Goods of another item, all sent back. */
  wrong?: string;
  /** Damaged goods, all sent back. */
  damaged?: string;
  /** Damaged goods that the supplier is asked for. */
  damagedAndClaimed?: string;
  /** Goods of another item that the supplier is asked for. */
  wrongAndClaimed?: string;
  /** The earlier claims these goods replace. Left out: the save says nothing about claims. */
  replaces?: readonly { claimId: string; quantity: string }[];
}

export interface Declared {
  expectedReceiptId: string;
  orderLineIds: string[];
}

const directory = new Directory();

/** The supplier, the item and the place every delivery of these specs uses. */
export const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

export function hostOptions(extras: HostExtras = {}) {
  return optionsFor(home(), directory, extras);
}

/** A reader at the home branch on the host's business date, who knows the supplier of these deliveries. */
export function readerAtDesk() {
  return readerFor(home().user, directory, () => Promise.resolve(HOST_BUSINESS_DATE));
}

/** The row of an expected receipt on the inbound board. */
export async function boardRowOf(expectedReceiptId: string) {
  const { rows } = await readInboundBoard(readerAtDesk(), {});
  return rows.find((row) => row.expectedReceiptId === expectedReceiptId);
}

/** A submitted expected receipt with one line per quantity, in pieces, of an order for as much unless told otherwise. */
export async function declareDelivery(
  declared: readonly string[],
  ordered: readonly string[] = declared,
): Promise<Declared> {
  const inPieces = (values: readonly string[]) => values.map((value) => ({ value, unit: 'EA' }));
  const orderLineIds = await placeOrderOf(hostOptions(), parties, {
    quantities: inPieces(ordered),
    confirm: true,
  });
  const expectedReceiptId = await submitExpected(directory, parties, {
    lineIds: orderLineIds,
    arrival: '2026-12-05',
    quantities: inPieces(declared),
  });
  return { expectedReceiptId, orderLineIds };
}

/** A second expected receipt for this much, in pieces, of an order line that one already names. */
export function declareMore(orderLineId: string, declared: string): Promise<string> {
  return submitExpected(directory, parties, {
    lineIds: [orderLineId],
    arrival: '2026-12-06',
    quantities: [{ value: declared, unit: 'EA' }],
  });
}

function discrepanciesOf(line: CountedLine) {
  const {
    shorts = [],
    excess,
    returned,
    wrong,
    damaged,
    damagedAndClaimed,
    wrongAndClaimed,
  } = line;
  const found = shorts.map((short) => ({ kind: 'short', ...short }));
  const accepted = { kind: 'excess', quantity: excess ?? '', disposition: 'accept' as const };
  const sentBack = { kind: 'excess', quantity: returned ?? '', disposition: 'return' as const };
  const wrongItem = { kind: 'wrong_item', quantity: wrong ?? '', disposition: 'return' as const };
  const broken = { kind: 'damaged', quantity: damaged ?? '', disposition: 'return' as const };
  const claimed = { disposition: 'claim' as const };
  return [
    ...found,
    ...(excess === undefined ? [] : [accepted]),
    ...(returned === undefined ? [] : [sentBack]),
    ...(wrong === undefined ? [] : [wrongItem]),
    ...(damaged === undefined ? [] : [broken]),
    ...(damagedAndClaimed === undefined
      ? []
      : [{ kind: 'damaged', quantity: damagedAndClaimed, ...claimed }]),
    ...(wrongAndClaimed === undefined
      ? []
      : [{ kind: 'wrong_item', quantity: wrongAndClaimed, ...claimed }]),
  ].map((entry) => ({
    ...entry,
    quantity: { value: entry.quantity, unit: 'EA' },
    reasonCode: 'count',
    note: null,
    photoFileIds: [],
  }));
}

/** A counted line as the save command takes it. */
export function draftLineOf(line: CountedLine) {
  const [counted] = countedLines(
    parties,
    [line.orderLineId],
    [{ value: line.counted, unit: 'EA' }],
  );
  if (!counted) {
    throw new Error('the counted line is missing');
  }
  return {
    ...counted,
    discrepancies: discrepanciesOf(line),
    ...(line.replaces && {
      replacesClaims: line.replaces.map(({ claimId, quantity }) => ({
        claimId,
        quantity: { value: quantity, unit: 'EA' },
      })),
    }),
  };
}

/** Saves a new draft that counts these lines, as the given user or else the corporate one. */
export async function saveCount(
  expectedReceiptId: string | null,
  lines: readonly CountedLine[],
  user: SeededUser = home().user,
): Promise<string> {
  const saved = await executeCommand(
    await callerWith(user),
    saveGoodsReceiptDraftCommand(hostOptions()),
    {
      commandId: uuidv7(),
      supplierId: parties.supplierId,
      expectedReceiptId,
      deliveryNoteRef: null,
      vehicleRef: null,
      goodsReceiptId: null,
      expectedVersion: null,
      lines: lines.map(draftLineOf),
    },
  );
  return saved.data.goodsReceiptId;
}

export async function confirmCount(
  goodsReceiptId: string,
  by: { user?: SeededUser; commandId?: string } & HostExtras = {},
) {
  const { user = home().user, commandId = uuidv7(), ...extras } = by;
  return executeCommand(
    await callerWith(user, extras.granted ?? ALL_KEYS),
    confirmGoodsReceiptCommand(hostOptions(extras)),
    { commandId, businessDate: HOST_BUSINESS_DATE, goodsReceiptId, expectedVersion: 1 },
  );
}

/** The status of the expected receipt and the stored progress of its lines. */
export function progressOf(expectedReceiptId: string) {
  return readAs(home().user, async (tx) => {
    const [receipt] = await tx
      .select({ status: expectedReceipt.status })
      .from(expectedReceipt)
      .where(eq(expectedReceipt.id, expectedReceiptId));
    const rows = await findProgressOf(tx, expectedReceiptId);
    return {
      status: receipt?.status,
      lines: rows.map((row) => ({
        id: row.id,
        received: row.receivedValue,
        closed: row.closedValue,
        stillExpected: row.stillExpectedValue,
        version: row.version,
      })),
    };
  });
}

/** Confirms as a clerk who may not approve, into this inventory. */
export function confirmAsClerk(inventory: FakeInventory, goodsReceiptId: string) {
  return confirmCount(goodsReceiptId, { granted: withoutApprove, inventory });
}

/** What the confirms posted to this inventory, line by line. */
export function postedQuantities(inventory: FakeInventory): string[] {
  return inventory.receiveCalls.flatMap(({ lines }) => lines.map((line) => line.quantity.value));
}
