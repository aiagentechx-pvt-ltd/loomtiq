import type { CreateInspectionRequestInput, ProductionResult } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { Quantity } from '@loomtiq/quantity';
import { deriveCommandId, WriteError, type CommandSession } from '@loomtiq/write';
import { inspectionGroups, totalWith } from '../domain';
import type { OrderOutputRow, OrderRow } from '../infra/order-repository';
import { ORDER_DOCUMENT_TYPE } from './held-order';
import type { ProductionPorts } from './ports';
import { RefusalAtField, refuseField, requirePort } from './refusal';

/** The type of a place where stock waits for its inspection. */
const QUALITY_PLACE = 'quality';

interface InspectOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

/** An output line that must be inspected, before it is posted. */
interface LineToInspect {
  /** Where the request names it. */
  readonly field: string;
  readonly toLocationId: string;
}

/** The same after the posting. */
export interface HeldLine extends LineToInspect {
  readonly output: OrderOutputRow;
  readonly lotCode: string | null;
  readonly handlingUnitCode: string | null;
  readonly posted: ProductionResult['produced'][number];
}

/** Refuses held output at any place but a quality place. Inventory would take it anywhere, because it looks at a place only when stock is put away or transferred. */
export async function assertQualityPlaces(
  tx: AppDatabase,
  ports: ProductionPorts,
  lines: readonly LineToInspect[],
): Promise<void> {
  if (lines.length === 0) {
    return;
  }
  const placeIds = [...new Set(lines.map(({ toLocationId }) => toLocationId))];
  const places = await requirePort(ports.lookupPlaces, 'lookupPlaces')(tx, placeIds);
  const refused = lines.find(
    ({ toLocationId }) => places.get(toLocationId)?.locationType !== QUALITY_PLACE,
  );
  if (refused !== undefined) {
    refuseField(
      `${refused.field}.toLocationId`,
      'This output must be inspected first. Put it at a quality place.',
    );
  }
}

/** What each stock key holds now. That can be more than this report brought in: after an adjustment the earlier part is still there, and only a request for all of it can release it. */
async function quantitiesHeld(
  tx: AppDatabase,
  ports: ProductionPorts,
  lines: readonly HeldLine[],
): Promise<(line: HeldLine) => Quantity> {
  const stockKeyIds = [...new Set(lines.map(({ posted }) => posted.toStockKeyId))];
  const stock = await requirePort(ports.lookupStock, 'lookupStock')(tx, stockKeyIds);
  return ({ posted: { toStockKeyId } }) => {
    const found = stock.get(toStockKeyId);
    if (found === undefined) {
      throw new Error(`Stock ${toStockKeyId} was posted but cannot be read back.`);
    }
    return found.onHand;
  };
}

type RequestedStock = Pick<CreateInspectionRequestInput, 'stockKeyId' | 'stockKeys' | 'lot'>;

/** The stock of one request: a key for each handling unit, or the one key of loose stock. */
function stockOf(
  group: readonly [HeldLine, ...HeldLine[]],
  order: OrderRow,
  heldOf: (line: HeldLine) => Quantity,
): RequestedStock {
  const [first] = group;
  const lotCode = first.lotCode ?? `${order.number}-${first.output.outputNumber}`;
  if (first.handlingUnitCode === null) {
    const lot = { lotCode, quantity: heldOf(first), units: [] };
    return { stockKeyId: first.posted.toStockKeyId, stockKeys: [], lot };
  }
  const byKey = new Map(group.map((line) => [line.posted.toStockKeyId, line]));
  const stockKeys = [...byKey].map(([stockKeyId, line]) => ({
    stockKeyId,
    handlingUnitCode: line.handlingUnitCode ?? '',
    lotCode: line.lotCode ?? undefined,
    quantity: heldOf(line),
  }));
  const quantity = stockKeys.map((key) => key.quantity).reduce(totalWith);
  return { stockKeyId: null, stockKeys, lot: { lotCode, quantity, units: [] } };
}

/**
 * Opens the inspections of the output that was just posted on hold (ADR-0039 D6), and gives their
 * ids. A request names the movement line, not the line of the order, because an order reports one
 * output in several parts and again after an adjustment.
 */
export async function openInspections(
  { tx, input, executeNested }: CommandSession<{ readonly commandId: string }>,
  { branchId, ports }: InspectOptions,
  { order, lines }: { readonly order: OrderRow; readonly lines: readonly HeldLine[] },
): Promise<string[]> {
  if (lines.length === 0) {
    return [];
  }
  const open = requirePort(ports.createInspectionRequest, 'createInspectionRequest');
  const companyId = await requirePort(ports.companyOfBranch, 'companyOfBranch')(tx, branchId);
  const heldOf = await quantitiesHeld(tx, ports, lines);
  const groups = inspectionGroups(
    lines.map((line) => ({
      ...line,
      itemId: line.output.itemId,
      variantId: line.output.variantId,
      stockKeyId: line.posted.toStockKeyId,
    })),
  );
  const requestIds: string[] = [];
  for (const group of groups) {
    const [{ field, output, posted }] = group;
    const { requestId } = await open({
      executeNested,
      branchId,
      companyId,
      command: {
        commandId: deriveCommandId(input.commandId, `inspection_request:${field}`),
        kind: 'incoming',
        source: 'production_output',
        sourceDocument: {
          module: 'production',
          type: ORDER_DOCUMENT_TYPE,
          id: order.id,
          lineId: posted.lineId,
        },
        itemId: output.itemId,
        variantId: output.variantId,
        supplierId: null,
        ...stockOf(group, order, heldOf),
        dueDate: null,
        priority: 'normal',
        previousRequestId: null,
        note: null,
      },
    }).catch((error: unknown) => {
      throw error instanceof WriteError ? new RefusalAtField(error, field) : error;
    });
    requestIds.push(requestId);
  }
  return requestIds;
}
