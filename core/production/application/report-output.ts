import { permissionKey } from '@loomtiq/auth';
import {
  productionFloorErrors,
  reportOutputCommandSchema,
  reportOutputResultSchema,
  type ProductionReportCommand,
  type ReportOutputCommand,
  type ReportOutputResult,
} from '@loomtiq/contracts';
import { deriveCommandId, type CommandDefinition, type CommandSession } from '@loomtiq/write';
import { judgePosting } from '../domain';
import { outputSave } from '../domain/permissions';
import { orderOutputsOf, type OrderOutputRow, type OrderRow } from '../infra/order-repository';
import { documentOf, holdOrderWithRequest, ORDER_FIELD, statusOf } from './held-order';
import { itemText } from './item-lookup';
import { requireOwnLots, type NamedLot } from './made-lots';
import { auditedReport } from './order-audit';
import type { LotName, ProductionPorts } from './ports';
import { storedRef } from './recipe-content';
import { ProductionRefusal, refuseField, requirePort } from './refusal';
import { startOrder } from './start-order';

interface ReportOutputOptions {
  readonly branchId: string;
  readonly ports: ProductionPorts;
}

type ReportSession = CommandSession<ReportOutputCommand>;
type ProducedLine = ProductionReportCommand['produced'][number];
type MadeLine = Extract<ReportOutputCommand['lines'][number], { kind: 'made' }>;

/** A line of the report and the output of the order that it brings in. */
interface ReportedLine {
  /** Where the request names it. */
  readonly field: string;
  readonly made: MadeLine;
  readonly output: OrderOutputRow;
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

/** Each line with its output. An item that the order packs comes in as pieces, never as a made line. */
function reportedLines(
  lines: ReportOutputCommand['lines'],
  outputs: readonly OrderOutputRow[],
): ReportedLine[] {
  return lines.map((made, index) => {
    if (made.kind === 'packed') {
      refuseField(`lines.${index}.kind`, 'Packed pieces cannot be reported yet.');
    }
    const { itemId, variantId } = storedRef(made);
    const output = outputs.find(
      (listed) =>
        listed.role !== 'packed' && listed.itemId === itemId && listed.variantId === variantId,
    );
    if (output === undefined) {
      const { outputNotOfOrder } = productionFloorErrors;
      const detail = itemText({ itemId, variantId });
      throw new ProductionRefusal(outputNotOfOrder, `lines.${index}.itemId`, detail);
    }
    return { field: `lines.${index}`, made, output };
  });
}

/** The lots that the lines name. A co-product or a by-product may have none. */
function lotsNamedBy(reported: readonly ReportedLine[]): NamedLot[] {
  return reported.flatMap(({ made: { lotCode: code }, output: { itemId }, field }) =>
    code === null ? [] : [{ field: `${field}.lotCode`, itemId, code }],
  );
}

/**
 * The lot of a line, as inventory is told. The line that makes a lot dates it with the business date
 * of the report. One onto a lot that exists states no date, because the dates of a lot never change
 * (ADR-0039 D6).
 */
function lotToPost(
  { made: { lotCode: code }, output: { itemId } }: ReportedLine,
  storedLots: readonly LotName[],
  businessDate: string,
): ProducedLine['lot'] {
  if (code === null) {
    return undefined;
  }
  const exists = storedLots.some((lot) => lot.itemId === itemId && lot.code === code);
  return {
    code,
    originPartyId: null,
    originLotCode: null,
    manufactureDate: exists ? null : businessDate,
    expiryDate: null,
    retestDate: null,
    attributes: [],
  };
}

/** One movement for all the lines. Inventory links what a movement consumes to everything it brings in, and this one consumes nothing. */
async function postOutput(
  session: ReportSession,
  options: ReportOutputOptions,
  { order, reported }: { order: OrderRow; reported: readonly ReportedLine[] },
): Promise<string> {
  const { branchId, ports } = options;
  const { commandId, businessDate, device, note } = session.input;
  const lots = lotsNamedBy(reported);
  const reading = { tx: session.tx, ports, order };
  const storedLots = await requireOwnLots(reading, lots);
  const { movementId } = await requirePort(
    ports.reportProduction,
    'reportProduction',
  )({
    executeNested: session.executeNested,
    branchId,
    command: {
      commandId: deriveCommandId(commandId, 'report_made'),
      businessDate,
      device,
      note,
      sourceDocument: documentOf(order),
      consumed: [],
      produced: reported.map((line) => ({
        itemId: line.output.itemId,
        variantId: line.output.variantId,
        quantity: line.made.quantity,
        toLocationId: line.made.toLocationId,
        status: 'available' as const,
        statusReason: null,
        lot: lotToPost(line, storedLots, businessDate),
        handlingUnit: line.made.handlingUnit ?? undefined,
      })),
    },
  });
  // Looked at again: another order may have made one of these lots between the first look and the posting.
  await requireOwnLots(reading, lots);
  return movementId;
}

/** Brings the output of an order into stock, in one part or several (ADR-0039 D6). What was reported so far is read from inventory. */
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
      const { order, statusAfter } = await takeOrderToReport(session, options);
      const reported = reportedLines(input.lines, await orderOutputsOf(tx, order.id));
      const movementId = await postOutput(session, options, { order, reported });
      const start = { statusAfter, reason: 'first_output', movementId } as const;
      return {
        result: {
          commandId: input.commandId,
          orderId: order.id,
          status: statusAfter,
          movementIds: [movementId],
          inspectionRequestIds: [],
          packingUse: [],
        },
        auditedRows: [
          ...reported.map(({ made: { quantity, lotCode }, output }) =>
            auditedReport(output, { movementId, quantity, lotCode }),
          ),
          ...(await startOrder(session, order, start)),
        ],
      };
    },
  };
}
