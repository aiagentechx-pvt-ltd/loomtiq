import type { ProductionReportCommand, ProductionResult } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { deriveCommandId, type CommandSession } from '@loomtiq/write';
import type { OrderOutputRow, OrderRow } from '../infra/order-repository';
import { documentOf } from './held-order';
import { assertCanBeInspected, type HeldLine } from './inspect-output';
import type { ProductionPorts } from './ports';
import { showRefusalAt, requirePort } from './refusal';

const AVAILABLE = { status: 'available', statusReason: null } as const;
/** How inventory names output that waits for quality. */
const ON_HOLD = { status: 'quality_hold', statusReason: 'awaiting_qc' } as const;

const PRODUCED_FIELD = /^produced\.(\d+)\.(.+)$/;
const CONSUMED_FIELD = /^consumed\.(\d+)\.(.+)$/;
/** A line of the movement: what it uses up comes first, then what it brings in. */
const MOVEMENT_LINE_FIELD = /^lines\.(\d+)\b/;

type ProducedLine = ProductionReportCommand['produced'][number];

/** Stock that a report brings in, checked against the outputs of the order. */
export interface OutputToPost extends Pick<
  ProducedLine,
  'quantity' | 'toLocationId' | 'handlingUnit' | 'lot'
> {
  /** Where the request names it. */
  readonly field: string;
  /** Where the request names its item, and its lot. */
  readonly itemField: string;
  readonly lotField: string;
  readonly output: OrderOutputRow;
}

/** The same, with whether it must be inspected before it may be used. */
export interface JudgedOutput extends OutputToPost {
  readonly isHeld: boolean;
}

/** Stock that a report uses up at the production place. */
export interface StockToConsume {
  /** Where the request names it. */
  readonly field: string;
  readonly stockKeyId: string;
  /** As it was typed. */
  readonly quantity: ProducedLine['quantity'];
}

/** What inventory posts as one movement. */
export interface ReportToPost {
  /** Names the movement within the command, the same on a retry. */
  readonly step: string;
  readonly consumed: readonly StockToConsume[];
  readonly produced: readonly JudgedOutput[];
}

export interface PostedReport {
  readonly movementId: string;
  /** Those that wait for their inspection, each with the movement line it became. */
  readonly held: readonly HeldLine[];
}

type Envelope = Pick<ProductionReportCommand, 'commandId' | 'businessDate' | 'device' | 'note'>;

/** A lot that a report makes or adds to. Its expiry date follows from the shelf life of the item. */
export const lotNamed = (code: string, manufactureDate: string | null): OutputToPost['lot'] => ({
  code,
  originPartyId: null,
  originLotCode: null,
  manufactureDate,
  expiryDate: null,
  retestDate: null,
  attributes: [],
});

/** Which of these outputs must be inspected, by the id of the item. Those have a lot, and go to a quality place. */
export async function itemsHeldOf(
  tx: AppDatabase,
  ports: ProductionPorts,
  outputs: readonly OutputToPost[],
): Promise<ReadonlySet<string>> {
  const itemIds = [...new Set(outputs.map(({ output }) => output.itemId))];
  const toInspect = await requirePort(ports.itemsToInspect, 'itemsToInspect')(tx, itemIds);
  const held = outputs.filter(({ output }) => toInspect.has(output.itemId));
  await assertCanBeInspected(
    tx,
    ports,
    held.map(({ field, lotField, toLocationId, lot }) => ({
      field,
      lotField,
      toLocationId,
      lotCode: lot?.code ?? null,
    })),
  );
  return toInspect;
}

/** A line as inventory takes it. */
export const producedLineOf = ({
  output,
  quantity,
  toLocationId,
  isHeld,
  lot,
  handlingUnit,
}: JudgedOutput): ProducedLine => ({
  itemId: output.itemId,
  variantId: output.variantId,
  quantity,
  toLocationId,
  ...(isHeld ? ON_HOLD : AVAILABLE),
  lot,
  handlingUnit,
});

function heldLines(
  outputs: readonly JudgedOutput[],
  { movementId, produced }: ProductionResult,
): HeldLine[] {
  return outputs.flatMap(({ field, output, lot, handlingUnit, isHeld }, index) => {
    const posted = produced[index];
    if (posted === undefined) {
      throw new Error(`The report posted ${produced.length} lines; ${field} is missing.`);
    }
    if (!isHeld) {
      return [];
    }
    if (lot === undefined) {
      throw new Error(`${field} was posted on hold without a lot.`);
    }
    const handlingUnitCode = handlingUnit?.code ?? null;
    return [{ field, output, lotCode: lot.code, handlingUnitCode, movementId, posted }];
  });
}

function outputField({ field, itemField, lotField }: OutputToPost, part: string): string {
  if (part === 'itemId' || part === 'variantId') {
    return itemField;
  }
  return /^lot\b/.test(part) ? lotField : `${field}.${part}`;
}

/** Where the request has what inventory refused. A report posts several movements, so its own numbers say nothing to the person. */
function requestField(field: string, { consumed, produced }: ReportToPost): string {
  const [, producedIndex, producedPart = ''] = PRODUCED_FIELD.exec(field) ?? [];
  const output = produced[Number(producedIndex)];
  if (output !== undefined) {
    return outputField(output, producedPart);
  }
  const [, consumedIndex, consumedPart = ''] = CONSUMED_FIELD.exec(field) ?? [];
  const stock = consumed[Number(consumedIndex)];
  if (stock !== undefined) {
    return `${stock.field}.${consumedPart}`;
  }
  const [, lineIndex] = MOVEMENT_LINE_FIELD.exec(field) ?? [];
  return [...consumed, ...produced][Number(lineIndex)]?.field ?? field;
}

/** Posts one movement of inventory for the order. */
export async function postReport(
  { input, executeNested }: Pick<CommandSession<Envelope>, 'input' | 'executeNested'>,
  { branchId, ports }: { readonly branchId: string; readonly ports: ProductionPorts },
  { order, report }: { readonly order: OrderRow; readonly report: ReportToPost },
): Promise<PostedReport> {
  const { commandId, businessDate, device, note } = input;
  const post = requirePort(ports.reportProduction, 'reportProduction');
  const posted = await post({
    executeNested,
    branchId,
    command: {
      commandId: deriveCommandId(commandId, report.step),
      businessDate,
      device,
      note,
      sourceDocument: documentOf(order),
      consumed: report.consumed.map(({ stockKeyId, quantity }) => ({ stockKeyId, quantity })),
      produced: report.produced.map(producedLineOf),
    },
  }).catch((error: unknown) => showRefusalAt(error, (field) => requestField(field, report)));
  return { movementId: posted.movementId, held: heldLines(report.produced, posted) };
}
