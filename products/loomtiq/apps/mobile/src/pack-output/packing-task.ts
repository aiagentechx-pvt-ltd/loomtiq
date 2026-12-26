import {
  productionFloorPaths,
  reportOutputCommandSchema,
  reportOutputResultSchema,
  type ProductionOrder,
  type ReportOutputCommand,
  type ReportOutputResult,
  type ScanResult,
} from '@loomtiq/contracts';
import type { FieldApi } from '@loomtiq/mobile-kit';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { wordsNotice, type Notice } from '../commands/send-failure';
import { readScan, readScannedStock, scanOrder, stockReferences } from '../production/order-reads';
import { isSameItem } from '../production/order-stock';
import type { Prepared } from '../production/use-kept-send';
import type { LastSaved, OrderTask } from '../production/use-order-task';
import type { ScanOutcome } from '../production/use-scans';
import { scanFailureNotice } from '../putaway/putaway-notices';
import {
  NOTHING_SCANNED,
  entryOf,
  packedOutputs,
  withBulk,
  withoutBulk,
  type PackWork,
} from './pack-steps';

const REFUSED_SCAN_WORDS = {
  unknown: 'floor.home.noMatch',
  otherItem: 'production.pack.otherLot',
  nothingLeft: 'production.dispense.nothingLeft',
} as const;

const refusedLot = (kind: keyof typeof REFUSED_SCAN_WORDS, code: string) => ({
  notice: wordsNotice(REFUSED_SCAN_WORDS[kind], { code }),
});

async function scanOrderToPack(api: FieldApi, code: string): Promise<ScanOutcome<PackWork>> {
  const read = await scanOrder(api, code);
  if ('notice' in read) {
    return read;
  }
  const { order } = read;
  return packedOutputs(order).length === 0
    ? { notice: wordsNotice('production.pack.nothingToPack', { number: code }) }
    : { goOn: () => ({ ...NOTHING_SCANNED, order }) };
}

/** Where the pieces go, when the label names exactly one place. */
function scannedPlace({ references }: ScanResult): ScanOutcome<PackWork> {
  const [place, another] = references.filter((reference) => reference.kind === 'location');
  if (place === undefined || another !== undefined) {
    return { notice: wordsNotice('floor.putaway.notOneBin') };
  }
  const { locationId, path } = place;
  return { goOn: (now) => ({ ...now, place: { locationId, path } }) };
}

/** The stock of the order's item that the label names, when it may be used. It may be of another order. */
async function scannedLot(
  api: FieldApi,
  order: ProductionOrder,
  label: ScanResult,
): Promise<ScanOutcome<PackWork>> {
  const code = label.scanned;
  const stock = await readScannedStock(api, label, new Set([order.item.id]));
  if (stock.kind !== 'found') {
    return refusedLot(stock.kind, code);
  }
  const bulk = stock.stockLines.filter((line) => isSameItem(line, order));
  if (bulk.length === 0) {
    return refusedLot('otherItem', code);
  }
  const usable = bulk.filter(({ status }) => status === 'available');
  if (usable.length > 0) {
    return { goOn: (now) => withBulk(now, usable) };
  }
  const isOnHold = bulk.some(({ status }) => status === 'quality_hold');
  const lot = bulk[0]?.lot?.code ?? code;
  return {
    notice: wordsNotice(isOnHold ? 'production.pack.lotHeld' : 'production.pack.lotBlocked', {
      lot,
    }),
  };
}

/** The order first, then the lot and the place in either order. The next scan of either replaces the last one. */
async function scan(
  api: FieldApi,
  { order }: PackWork,
  code: string,
): Promise<ScanOutcome<PackWork>> {
  if (order === undefined) {
    return scanOrderToPack(api, code);
  }
  try {
    const label = await readScan(api, code);
    const namesOnlyPlaces =
      label.references.length > 0 && stockReferences(label.references).length === 0;
    return namesOnlyPlaces ? scannedPlace(label) : await scannedLot(api, order, label);
  } catch (error) {
    return { notice: scanFailureNotice(error) };
  }
}

/** Reporting the pieces packed from one lot of the order's item. */
export const packingTask: OrderTask<PackWork, ReportOutputCommand, ReportOutputResult> = {
  path: productionFloorPaths.reportOutput,
  resultSchema: reportOutputResultSchema,
  words: {
    forbidden: 'production.pack.forbidden',
    signedOut: 'production.pack.signedOut',
    unknown: 'production.pack.sendFailed',
  },
  kept: new Map(),
  nothingScanned: NOTHING_SCANNED,
  scan,
  // The code may have been meant as the lot or as the place, so both are scanned again.
  afterRefusedScan: ({ order }) => ({ ...NOTHING_SCANNED, order }),
  afterSaved: withoutBulk,
};

export type LastPacking = LastSaved<ReportOutputCommand, PackWork, ReportOutputResult>;

const wrongEntry = (): { notice: Notice } => ({
  notice: wordsNotice('production.pack.countInvalid'),
});

/**
 * One command with a line for each output that something was entered for, or why there is none. The
 * containers and labels were dispensed against their own lines, so `materials` is empty.
 * The button is hidden until all three are scanned and off without a date, so only a wrong entry is refused here.
 */
export function preparePacking(
  work: PackWork,
  businessDate: string | undefined,
): Prepared<ReportOutputCommand, PackWork> {
  const { order, bulk, place } = work;
  if (order === undefined || bulk === undefined || place === undefined) {
    return wrongEntry();
  }
  const lines = packedOutputs(order).flatMap(({ outputNo, item, variant, expected }) => {
    const entry = entryOf(work, outputNo);
    const pieces = entry.pieces.trim();
    const used = entry.used.trim();
    if (pieces === '' && used === '') {
      return [];
    }
    return [
      {
        kind: 'packed',
        itemId: item.id,
        variantId: variant?.id ?? null,
        bulk: { stockKeyId: bulk.stockKeyId, quantity: { value: used, unit: bulk.onHand.unit } },
        materials: [],
        pieces: [
          { toLocationId: place.locationId, quantity: { value: pieces, unit: expected.unit } },
        ],
      },
    ];
  });
  const command = reportOutputCommandSchema.safeParse({
    commandId: newUuidV7(),
    businessDate,
    orderId: order.orderId,
    lines,
  });
  return command.success ? { command: command.data, work } : wrongEntry();
}
