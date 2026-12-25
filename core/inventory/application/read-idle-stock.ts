import {
  idleStockQuerySchema,
  idleStockSchema,
  stockHealthLimits,
  stockHealthMessages,
  type IdleStock,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDaysToBusinessDate } from '@loomtiq/periods';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { daysSince } from '../domain/stock-age';
import { findItemCopies, findItemVariantCopies } from '../infra/item-copy-repository';
import { findLots } from '../infra/lot-repository';
import {
  countIdleStock,
  findIdleStockLines,
  findPlacesOutsideWarehouse,
} from '../infra/stock-age-queries';
import { presentIds } from './present-ids';
import { quantityIn, unitCodesOf } from './read-quantities';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';

interface IdleStockInput {
  readonly branchId: string;
  readonly businessDate: string;
  readonly query: unknown;
}

/** The days to use: those asked for when the pack offers them, else the pack's first choice. */
function idleDaysOf(asked: number | undefined, choices: readonly number[]): number | null {
  if (asked === undefined) {
    return choices[0] ?? null;
  }
  if (choices.length > 0 && !choices.includes(asked)) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [{ field: 'days', message: stockHealthMessages.daysNotOffered }],
    });
  }
  return asked;
}

type IdleStockLineRow = Awaited<ReturnType<typeof findIdleStockLines>>[number];

function requireRow<Found>(found: ReadonlyMap<string, Found>, id: string, subject: string): Found {
  const row = found.get(id);
  if (row === undefined) {
    throw new Error(`Idle stock names ${subject} ${id}, which is not stored.`);
  }
  return row;
}

async function namedLines(
  tx: AppDatabase,
  ports: InventoryReadPorts,
  {
    rows,
    businessDate,
  }: { readonly rows: readonly IdleStockLineRow[]; readonly businessDate: string },
) {
  const items = await findItemCopies(tx, presentIds(rows.map(({ itemId }) => itemId)));
  const variants = await findItemVariantCopies(
    tx,
    presentIds(rows.map(({ variantId }) => variantId)),
  );
  const lots = await findLots(tx, presentIds(rows.map(({ lotId }) => lotId)));
  const codes = await unitCodesOf(tx, ports, [...items.values()]);
  return rows.map(({ itemId, variantId, lotId, onHand, ...line }) => {
    const item = requireRow(items, itemId, 'item');
    const variant = variantId === null ? null : requireRow(variants, variantId, 'variant');
    return {
      ...line,
      item: { id: item.id, code: item.code, name: item.name },
      variant: variant && { id: variant.id, code: variant.code, label: variant.label },
      lotCode: lotId === null ? null : requireRow(lots, lotId, 'lot').code,
      quantity: quantityIn(codes, item.baseUnitId, onHand),
      idleDays: daysSince(line.lastMovedOn, businessDate),
    };
  });
}

/** The branch's packages that did not move for the days asked, and the lines that wait longest. */
export function readIdleStock(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  { branchId, businessDate, query }: IdleStockInput,
): Promise<IdleStock> {
  const dayChoices = ports.stockHealth?.().idleDayChoices ?? [];
  const days = idleDaysOf(parseQuery(idleStockQuerySchema, query).days, dayChoices);
  const lastMovedOnOrBefore = days === null ? null : addDaysToBusinessDate(businessDate, -days);
  return readInScope(reader, async (tx) => {
    const idle = {
      branchId,
      places: await findPlacesOutsideWarehouse(tx, branchId),
      lastMovedOnOrBefore,
    };
    const counts = await countIdleStock(tx, idle);
    const rows = await findIdleStockLines(tx, {
      ...idle,
      limit: stockHealthLimits.idleLinesMax,
    });
    return idleStockSchema.parse({
      days,
      dayChoices,
      ...counts,
      lines: await namedLines(tx, ports, { rows, businessDate }),
    });
  });
}
