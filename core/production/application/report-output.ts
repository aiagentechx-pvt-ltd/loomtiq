import { permissionKey } from '@loomtiq/auth';
import {
  productionFloorErrors,
  reportOutputCommandSchema,
  reportOutputResultSchema,
  type ReportOutputCommand,
  type ReportOutputResult,
} from '@loomtiq/contracts';
import type { CommandDefinition, CommandSession } from '@loomtiq/write';
import { judgePosting } from '../domain';
import { outputSave } from '../domain/permissions';
import { orderOutputsOf, type OrderOutputRow, type OrderRow } from '../infra/order-repository';
import { holdOrderWithRequest, ORDER_FIELD, statusOf } from './held-order';
import { openInspections } from './inspect-output';
import { itemText } from './item-lookup';
import { requireLotsOfProduction, requireOwnLots, type NamedLot } from './made-lots';
import { auditedReport } from './order-audit';
import { itemsHeldOf, lotNamed, postReport, type OutputToPost } from './output-to-post';
import { lockStockToPack, postPackings } from './pack-output';
import { packingsOf, type NamedPackedLine } from './packed-lines';
import { packingUseOf } from './packing-use';
import type { LotName, ProductionPorts } from './ports';
import { storedId, storedRef } from './recipe-content';
import { ProductionRefusal, refuseField } from './refusal';
import { startOrder } from './start-order';

interface ReportOutputOptions {
  readonly branchId: string;
  /** The business date of the branch, read before the transaction. */
  readonly today: string;
  readonly ports: ProductionPorts;
}

type ReportSession = CommandSession<ReportOutputCommand>;
type MadeLine = Extract<ReportOutputCommand['lines'][number], { kind: 'made' }>;

/** A lot keeps the date of the report that makes it for good, and its expiry date follows from that. */
function assertNotInFuture(businessDate: string, today: string): void {
  if (businessDate > today) {
    refuseField('businessDate', `Output cannot be reported for a day after today (${today}).`);
  }
}

/** The order, held with its request because stock is posted, and the status it has after a report. */
async function takeOrderToReport(
  { tx, input }: ReportSession,
  { branchId, ports }: ReportOutputOptions,
) {
  const named = { orderId: input.orderId, branchId, ports };
  const { order } = await holdOrderWithRequest(tx, named, ORDER_FIELD);
  const posting = judgePosting(statusOf(order), 'output');
  if (posting.kind === 'refused') {
    throw new ProductionRefusal(posting.refusal, ORDER_FIELD, posting.detail);
  }
  return { order, statusAfter: posting.statusAfter };
}

/** The output of the order that a line brings in. An item that the order packs comes in as pieces, never as a made line. */
function outputOf(made: MadeLine, field: string, outputs: readonly OrderOutputRow[]) {
  const ref = storedRef(made);
  const output = outputs.find(
    ({ role, itemId, variantId }) =>
      role !== 'packed' && itemId === ref.itemId && variantId === ref.variantId,
  );
  if (output === undefined) {
    const { outputNotOfOrder } = productionFloorErrors;
    throw new ProductionRefusal(outputNotOfOrder, `${field}.itemId`, itemText(ref));
  }
  return output;
}

interface NamedMadeLine {
  /** Where the request names it. */
  readonly field: string;
  readonly made: MadeLine;
}

/** The lines of a report by their kind, each with where the request names it. */
function linesByKind({ lines }: ReportOutputCommand) {
  const madeLines: NamedMadeLine[] = [];
  const packedLines: NamedPackedLine[] = [];
  for (const [index, line] of lines.entries()) {
    const field = `lines.${index}`;
    if (line.kind === 'made') {
      madeLines.push({ field, made: line });
    } else {
      packedLines.push({ field, packed: line });
    }
  }
  return { madeLines, packedLines };
}

/** The lots that the made lines name. A co-product or a by-product may have none. */
function lotsNamedBy(lines: readonly NamedMadeLine[]): NamedLot[] {
  return lines.flatMap(({ field, made: { lotCode: code, itemId } }) =>
    code === null ? [] : [{ field: `${field}.lotCode`, itemId: storedId(itemId), code }],
  );
}

/** The lots that the pieces go into, each shown at the bulk that gives it its code. */
const lotsOfPieces = (pieces: readonly OutputToPost[]): NamedLot[] =>
  pieces.flatMap(({ lot, lotField: field, output: { itemId } }) =>
    lot === undefined ? [] : [{ field, itemId, code: lot.code }],
  );

/**
 * The lot of a made line, as inventory is told. The line that makes a lot dates it with the business
 * date of the report. One onto a lot that exists states no date, because the dates of a lot never
 * change (ADR-0039 D6).
 */
function lotToPost(
  { lotCode: code, itemId }: MadeLine,
  storedLots: readonly LotName[],
  businessDate: string,
): OutputToPost['lot'] {
  if (code === null) {
    return undefined;
  }
  const exists = storedLots.some((lot) => lot.itemId === storedId(itemId) && lot.code === code);
  return lotNamed(code, exists ? null : businessDate);
}

interface MadeContent {
  readonly order: OrderRow;
  readonly lines: readonly NamedMadeLine[];
  readonly outputs: readonly OrderOutputRow[];
}

async function madeOutputs(
  { tx, input }: ReportSession,
  { ports }: ReportOutputOptions,
  { order, lines, outputs }: MadeContent,
): Promise<OutputToPost[]> {
  const matched = lines.map((line) => ({
    ...line,
    output: outputOf(line.made, line.field, outputs),
  }));
  const storedLots = await requireOwnLots({ tx, ports, order }, lotsNamedBy(lines));
  return matched.map(({ field, made, output }) => ({
    field,
    itemField: `${field}.itemId`,
    lotField: `${field}.lotCode`,
    output,
    quantity: made.quantity,
    toLocationId: made.toLocationId,
    handlingUnit: made.handlingUnit ?? undefined,
    lot: lotToPost(made, storedLots, input.businessDate),
  }));
}

/** Everything the report brings in and uses up, checked, with nothing posted. */
async function contentOf(session: ReportSession, options: ReportOutputOptions, order: OrderRow) {
  const { tx, input, stamp } = session;
  const { ports, today } = options;
  const outputs = await orderOutputsOf(tx, order.id);
  const { madeLines, packedLines } = linesByKind(input);
  const made = await madeOutputs(session, options, { order, lines: madeLines, outputs });
  const context = { tx, ports, order, outputs, packedById: stamp.actorId, today };
  const packings = await packingsOf(context, packedLines);
  const pieces = packings.flatMap((packing) => packing.pieces);
  const pieceLots = lotsOfPieces(pieces);
  await requireLotsOfProduction({ tx, ports }, pieceLots);
  const heldItems = await itemsHeldOf(tx, ports, [...made, ...pieces]);
  const withHold = (output: OutputToPost) => ({
    ...output,
    isHeld: heldItems.has(output.output.itemId),
  });
  return {
    made: made.map(withHold),
    madeLots: lotsNamedBy(madeLines),
    pieceLots,
    packings: packings.map((packing) => ({ ...packing, pieces: packing.pieces.map(withHold) })),
  };
}

/**
 * Posts the made lines as one movement, and each packed line as its own. Inventory links what a
 * movement consumes to everything it brings in, and the made lines consume nothing: their materials
 * were consumed when they were dispensed.
 */
async function postContent(
  session: ReportSession,
  options: ReportOutputOptions,
  {
    order,
    made,
    madeLots,
    pieceLots,
    packings,
  }: Awaited<ReturnType<typeof contentOf>> & { order: OrderRow },
) {
  if (packings.length > 0) {
    await lockStockToPack(session, options, { order, packings, made });
  }
  const madeReport = { step: 'report_made', consumed: [], produced: made };
  const ofMade =
    made.length === 0
      ? []
      : [
          {
            ...(await postReport(session, options, { order, report: madeReport })),
            produced: made,
          },
        ];
  // Looked at again: another order may have made one of these lots between the first look and the posting.
  const reading = { tx: session.tx, ports: options.ports };
  await requireOwnLots({ ...reading, order }, madeLots);
  const packed = await postPackings(session, options, { order, packings });
  // The same for the pieces: a receipt may have made their lot meanwhile.
  await requireLotsOfProduction(reading, pieceLots);
  const reports = [
    ...ofMade,
    ...packed.reports.map(({ packing, ...report }) => ({ ...report, produced: packing.pieces })),
  ];
  return {
    movementIds: [
      ...ofMade.map(({ movementId }) => movementId),
      ...packed.movedBy,
      ...packed.reports.map(({ movementId }) => movementId),
    ],
    reports,
    auditedRows: [
      ...reports.flatMap(({ movementId, produced }) =>
        produced.map(({ output, quantity, lot }) =>
          auditedReport(output, { movementId, quantity, lotCode: lot?.code ?? null }),
        ),
      ),
      ...packed.auditedRows,
    ],
  };
}

/** Brings the output of an order into stock, in one part or several, and packs it (ADR-0039 D6). What was reported so far is read from inventory. */
export function reportOutputCommand(
  options: ReportOutputOptions,
): CommandDefinition<ReportOutputCommand, ReportOutputResult> {
  return {
    module: 'production',
    name: 'report_output',
    permission: { kind: 'catalogue', key: permissionKey(outputSave) },
    schema: reportOutputCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: reportOutputResultSchema,
    handle: async (session) => {
      const { tx, input } = session;
      assertNotInFuture(input.businessDate, options.today);
      const { order, statusAfter } = await takeOrderToReport(session, options);
      const content = await contentOf(session, options, order);
      const posted = await postContent(session, options, { order, ...content });
      const inspectionRequestIds = await openInspections(session, options, {
        order,
        lines: posted.reports.flatMap(({ held }) => held),
      });
      const [first] = posted.reports;
      if (first === undefined) {
        throw new Error(`Report ${input.commandId} posted nothing.`);
      }
      const start = {
        statusAfter,
        reason: 'first_output',
        movementId: first.movementId,
      } as const;
      return {
        result: {
          commandId: input.commandId,
          orderId: order.id,
          status: statusAfter,
          movementIds: posted.movementIds,
          inspectionRequestIds,
          packingUse: await packingUseOf(tx, options.ports, order),
        },
        auditedRows: [...posted.auditedRows, ...(await startOrder(session, order, start))],
      };
    },
  };
}
