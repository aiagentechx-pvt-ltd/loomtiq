import {
  dispenseCommandSchema,
  dispenseResultSchema,
  productionFloorPaths,
  type DispenseCommand,
  type DispenseResult,
} from '@loomtiq/contracts';
import type { FieldApi } from '@loomtiq/mobile-kit';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { wordsNotice } from '../commands/send-failure';
import { readScan, readScannedStock, scanOrder } from '../production/order-reads';
import type { Prepared } from '../production/use-kept-send';
import type { LastSaved, OrderTask } from '../production/use-order-task';
import type { ScanOutcome } from '../production/use-scans';
import { scanFailureNotice } from '../putaway/putaway-notices';
import {
  NOTHING_SCANNED,
  afterDispensing,
  choicesFor,
  openLines,
  weightOnLabel,
  withScannedStock,
  withoutStock,
  type DispenseWork,
} from './dispense-steps';

const REFUSED_SCAN_WORDS = {
  unknown: 'floor.home.noMatch',
  otherItem: 'production.dispense.otherItem',
  nothingLeft: 'production.dispense.nothingLeft',
} as const;

const refusedScan = (kind: keyof typeof REFUSED_SCAN_WORDS, code: string) => ({
  notice: wordsNotice(REFUSED_SCAN_WORDS[kind], { code }),
});

/** The order first, then the stock. The next scan of stock replaces the last one. */
async function scan(
  api: FieldApi,
  { order }: DispenseWork,
  code: string,
): Promise<ScanOutcome<DispenseWork>> {
  if (order === undefined) {
    const read = await scanOrder(api, code);
    return 'notice' in read ? read : { goOn: () => ({ ...NOTHING_SCANNED, order: read.order }) };
  }
  try {
    const label = await readScan(api, code);
    const itemIds = new Set(openLines(order).map(({ item }) => item.id));
    const stock = await readScannedStock(api, label, itemIds);
    if (stock.kind !== 'found') {
      return refusedScan(stock.kind, code);
    }
    const choices = choicesFor(order, stock.stockLines);
    const weight = weightOnLabel(label.gs1Elements);
    return choices.length === 0
      ? refusedScan('otherItem', code)
      : { goOn: (now) => withScannedStock(now, { choices, weight }) };
  } catch (error) {
    return { notice: scanFailureNotice(error) };
  }
}

/** Dispensing against a line of an order. */
export const dispensingTask: OrderTask<DispenseWork, DispenseCommand, DispenseResult> = {
  path: productionFloorPaths.dispense,
  resultSchema: dispenseResultSchema,
  words: {
    forbidden: 'production.dispense.forbidden',
    signedOut: 'production.dispense.signedOut',
    unknown: 'production.dispense.sendFailed',
  },
  kept: new Map(),
  nothingScanned: NOTHING_SCANNED,
  scan,
  afterRefusedScan: withoutStock,
  afterSaved: (now, result) =>
    result === undefined ? withoutStock(now) : afterDispensing(now, result),
};

export type LastDispensing = LastSaved<DispenseCommand, DispenseWork, DispenseResult>;

/** The command for the chosen stock, or why there is none. The button is off without stock or a date. */
export function prepareDispensing(
  work: DispenseWork,
  businessDate: string | undefined,
): Prepared<DispenseCommand, DispenseWork> {
  const { choice, enteredQuantity } = work;
  const command = dispenseCommandSchema.safeParse({
    commandId: newUuidV7(),
    businessDate,
    orderLineId: choice?.lineId,
    stockKeyId: choice?.stock.stockKeyId,
    quantity: { value: enteredQuantity.trim(), unit: choice?.stock.onHand.unit },
  });
  return command.success
    ? { command: command.data, work }
    : { notice: wordsNotice('production.dispense.quantityInvalid') };
}
