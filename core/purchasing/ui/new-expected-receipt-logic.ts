import {
  inventoryCommandLimits,
  saveExpectedReceiptSchema,
  type OpenOrderLine,
  type SaveExpectedReceiptInput,
} from '@loomtiq/contracts';
import { compareDecimal, parseDecimal, subtractDecimal } from '@loomtiq/decimal';
import { unitSymbol } from '@loomtiq/ui/form';
import type { MessageKey, useMessages } from '@loomtiq/ui/shell';
import { fieldsFromIssues, refusalSentence, type WriteFailureBody } from '@loomtiq/write/envelope';
import { purchasingErrorKey, purchasingErrorText } from './purchasing-error-messages';

type Messages = ReturnType<typeof useMessages>;

/** The typed quantity of each chosen order line, by the order line's id. A line without one is not chosen. */
export type ChosenQuantities = Readonly<Record<string, string>>;

export interface ReceiptHeader {
  supplierId: string;
  /** A plain `YYYY-MM-DD` date; empty until the clerk enters one. */
  expectedArrivalDate: string;
  supplierDocumentRef: string;
  vehicleRef: string;
}

export const blankReceiptHeader: ReceiptHeader = {
  supplierId: '',
  expectedArrivalDate: '',
  supplierDocumentRef: '',
  vehicleRef: '',
};

/** What stopped the receipt: at a header field, at an order line (by its id), or as one line above the form. */
export interface EntryProblems {
  fields: Readonly<Partial<Record<keyof ReceiptHeader, string>>>;
  lines: Readonly<Record<string, string>>;
  general: string | null;
}

export const noProblems: EntryProblems = { fields: {}, lines: {}, general: null };

/** What is still open after the other live expected receipts, or blank when they declare all of it. */
export function prefilledQuantity(line: OpenOrderLine): string {
  const left = subtractDecimal(line.openQuantity.value, line.declaredOnOtherExpectedReceipts.value);
  return compareDecimal(left, '0') > 0 ? left : '';
}

/** Why the typed quantity cannot be declared in the line's unit, or null when it can. */
function quantityProblem(
  typed: string,
  line: Pick<OpenOrderLine, 'openQuantity' | 'unitDecimals'>,
  t: Messages,
): string | null {
  try {
    const quantity = parseDecimal(typed.trim());
    if (!quantity.gt(0)) {
      return t('purchasing.newExpectedReceipt.error.quantity');
    }
    return quantity.decimalPlaces() > line.unitDecimals
      ? t('purchasing.newExpectedReceipt.error.decimals', {
          unit: unitSymbol(line.openQuantity.unit),
          decimals: line.unitDecimals,
        })
      : null;
  } catch {
    // Text that is not a decimal is a mistake to show beside the box, not a failure.
    return t('purchasing.newExpectedReceipt.error.quantity');
  }
}

/** An order line the receipt declares, with the quantity typed for it. */
export interface ChosenLine {
  line: OpenOrderLine;
  typed: string;
}

/** The quantity problem of each chosen line that has one, by the order line's id. */
export function quantityProblemsOf(
  chosenLines: readonly ChosenLine[],
  t: Messages,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    chosenLines.flatMap(({ line, typed }) => {
      const problem = quantityProblem(typed, line, t);
      return problem === null ? [] : [[line.purchaseOrderLineId, problem]];
    }),
  );
}

function nullIfBlank(text: string): string | null {
  return text.trim() === '' ? null : text.trim();
}

/** The save command's body, with the chosen lines in the order the table shows them. */
export function saveBodyOf(
  header: ReceiptHeader,
  chosenLines: readonly ChosenLine[],
): Omit<SaveExpectedReceiptInput, 'commandId'> {
  return {
    expectedReceiptId: null,
    expectedVersion: null,
    supplierId: header.supplierId,
    expectedArrivalDate: header.expectedArrivalDate,
    supplierDocumentRef: nullIfBlank(header.supplierDocumentRef),
    vehicleRef: nullIfBlank(header.vehicleRef),
    replaces: null,
    source: null,
    lines: chosenLines.map(({ line, typed }) => ({
      purchaseOrderLineId: line.purchaseOrderLineId,
      quantity: { value: typed.trim(), unit: line.openQuantity.unit },
      supplierLotCode: null,
      units: [],
    })),
  };
}

interface FieldWords {
  /** The path the write path names, `lines.0.quantity` or `lines[0].quantity.value`. */
  field: string;
  words: string;
}

const headerFields = Object.keys(blankReceiptHeader);

function isHeaderField(name: string): name is keyof ReceiptHeader {
  return headerFields.includes(name);
}

/** Puts each problem where the screen shows that field, or above the form when it has no place. */
function placeProblems(
  found: readonly FieldWords[],
  command: Pick<SaveExpectedReceiptInput, 'lines'>,
): EntryProblems {
  const fields: Partial<Record<keyof ReceiptHeader, string>> = {};
  const lines: Record<string, string> = {};
  let general: string | null = null;
  for (const { field, words } of found) {
    const lineIndex = field.match(/^lines(?:\.|\[)(\d+)\b/)?.[1];
    const lineId = lineIndex && command.lines[Number(lineIndex)]?.purchaseOrderLineId;
    if (lineId) {
      lines[lineId] ??= words;
    } else if (isHeaderField(field)) {
      fields[field] ??= words;
    } else {
      general ??= words;
    }
  }
  return { fields, lines, general };
}

const headerWords = {
  supplierId: 'purchasing.newExpectedReceipt.error.supplier',
  expectedArrivalDate: 'purchasing.newExpectedReceipt.error.arrival',
  supplierDocumentRef: 'purchasing.newExpectedReceipt.error.tooLong',
  vehicleRef: 'purchasing.newExpectedReceipt.error.tooLong',
} as const satisfies Record<keyof ReceiptHeader, MessageKey>;

/** The contract's issue in the clerk's words; the validator's own text is for developers. */
function issueWords(field: string, t: Messages): string {
  if (isHeaderField(field)) {
    return t(headerWords[field], { max: inventoryCommandLimits.referenceLength });
  }
  return field === 'lines'
    ? t('purchasing.newExpectedReceipt.error.lines', { max: inventoryCommandLimits.linesMax })
    : t('purchasing.newExpectedReceipt.error.quantity');
}

/** What the contract finds wrong with the command before it is sent, or null when it can be sent. */
export function commandProblems(
  command: SaveExpectedReceiptInput,
  t: Messages,
): EntryProblems | null {
  const parsed = saveExpectedReceiptSchema.safeParse(command);
  if (parsed.success) {
    return null;
  }
  const found = fieldsFromIssues(parsed.error.issues).map(({ field }) => ({
    field,
    words: issueWords(field, t),
  }));
  return placeProblems(found, command);
}

/** The refusal of a whole command as one line. */
export function refusalText(failure: WriteFailureBody, t: Messages): string {
  return purchasingErrorKey(failure.code) === null
    ? refusalSentence(failure)
    : purchasingErrorText(failure, t);
}

/**
 * The server's refusal of the save, at the fields it names. After a reload the form is empty and does
 * not show the command that was sent again, so the words go above it.
 */
export function refusalProblems(
  failure: WriteFailureBody,
  refused: { command: SaveExpectedReceiptInput; isOnForm: boolean },
  t: Messages,
): EntryProblems {
  const found = (failure.fields ?? []).map(({ field, message }) => ({
    field,
    words: purchasingErrorText({ code: failure.code, message }, t),
  }));
  const [first] = found;
  if (first === undefined) {
    return { ...noProblems, general: refusalText(failure, t) };
  }
  return refused.isOnForm
    ? placeProblems(found, refused.command)
    : { ...noProblems, general: first.words };
}
