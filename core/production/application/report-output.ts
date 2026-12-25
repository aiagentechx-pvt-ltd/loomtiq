import { permissionKey } from '@loomtiq/auth';
import {
  productionFloorErrors,
  reportOutputCommandSchema,
  reportOutputResultSchema,
  type ProductionReportCommand,
  type ProductionResult,
  type ReportOutputCommand,
  type ReportOutputResult,
} from '@loomtiq/contracts';
import { deriveCommandId, type CommandDefinition, type CommandSession } from '@loomtiq/write';
import { judgePosting } from '../domain';
import { outputSave } from '../domain/permissions';
import { orderOutputsOf, type OrderOutputRow, type OrderRow } from '../infra/order-repository';
import { documentOf, holdOrderWithRequest, ORDER_FIELD, statusOf } from './held-order';
import { assertQualityPlaces, openInspections, type HeldLine } from './inspect-output';
import { itemText } from './item-lookup';
import { auditedReport } from './order-audit';
import type { LotName, ProductionPorts } from './ports';
import { storedId, storedRef } from './recipe-content';
import { ProductionRefusal, refuseField, requirePort } from './refusal';
import { startOrder } from './start-order';

const AVAILABLE = { status: 'available', statusReason: null } as const;
/** How inventory names output that waits for quality. */
const ON_HOLD = { status: 'quality_hold', statusReason: 'awaiting_qc' } as const;

interface ReportOutputOptions {
  readonly branchId: string;
  /** The business date of the branch, read before the transaction. */
  readonly today: string;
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
  /** It must be inspected before it may be used. */
  readonly isHeld: boolean;
}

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

/** Each line with its output, and whether it is held. Held output must go to a quality place. */
async function reportedLines(
  { tx, input }: ReportSession,
  { ports }: ReportOutputOptions,
  order: OrderRow,
): Promise<ReportedLine[]> {
  const outputs = await orderOutputsOf(tx, order.id);
  const lines = input.lines.map((made, index) => {
    const field = `lines.${index}`;
    if (made.kind === 'packed') {
      refuseField(`${field}.kind`, 'Packed pieces cannot be reported yet.');
    }
    return { field, made, output: outputOf(made, field, outputs) };
  });
  const itemIds = [...new Set(lines.map(({ output }) => output.itemId))];
  const toInspect = await requirePort(ports.itemsToInspect, 'itemsToInspect')(tx, itemIds);
  const reported = lines.map((line) => ({ ...line, isHeld: toInspect.has(line.output.itemId) }));
  const held = reported.filter(({ isHeld }) => isHeld);
  await assertQualityPlaces(
    tx,
    ports,
    held.map(({ field, made }) => ({ field, toLocationId: storedId(made.toLocationId) })),
  );
  return reported;
}

/** Those of the lots reported that exist already. */
async function storedLotsOf(
  { tx }: ReportSession,
  { ports }: ReportOutputOptions,
  reported: readonly ReportedLine[],
): Promise<readonly LotName[]> {
  const named = reported.flatMap(({ made: { lotCode: code }, output: { itemId } }) =>
    code === null ? [] : [{ itemId, code }],
  );
  return named.length === 0 ? [] : requirePort(ports.lookupLots, 'lookupLots')(tx, named);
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
): Promise<ProductionResult> {
  const { branchId, ports } = options;
  const { commandId, businessDate, device, note } = session.input;
  const storedLots = await storedLotsOf(session, options, reported);
  return requirePort(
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
        ...(line.isHeld ? ON_HOLD : AVAILABLE),
        lot: lotToPost(line, storedLots, businessDate),
        handlingUnit: line.made.handlingUnit ?? undefined,
      })),
    },
  });
}

/** The lines that wait for their inspection, each with the movement line it became. */
function heldLines(
  reported: readonly ReportedLine[],
  produced: ProductionResult['produced'],
): HeldLine[] {
  return reported.flatMap(({ field, made, output, isHeld }, index) => {
    const posted = produced[index];
    if (posted === undefined) {
      throw new Error(`The report posted ${produced.length} lines; ${field} is missing.`);
    }
    const { toLocationId, lotCode, handlingUnit } = made;
    const handlingUnitCode = handlingUnit?.code ?? null;
    return isHeld ? [{ field, toLocationId, output, lotCode, handlingUnitCode, posted }] : [];
  });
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
      const { input } = session;
      assertNotInFuture(input.businessDate, options.today);
      const { order, statusAfter } = await takeOrderToReport(session, options);
      const reported = await reportedLines(session, options, order);
      const { movementId, produced } = await postOutput(session, options, { order, reported });
      const inspectionRequestIds = await openInspections(session, options, {
        order,
        lines: heldLines(reported, produced),
      });
      const start = { statusAfter, reason: 'first_output', movementId } as const;
      return {
        result: {
          commandId: input.commandId,
          orderId: order.id,
          status: statusAfter,
          movementIds: [movementId],
          inspectionRequestIds,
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
