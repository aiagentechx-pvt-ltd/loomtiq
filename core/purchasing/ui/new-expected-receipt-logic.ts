import {
  inventoryCommandLimits,
  purchasingLimits,
  saveExpectedReceiptSchema,
  type OpenOrderLine,
  type SaveExpectedReceiptInput,
} from '@loomtiq/contracts';
import { compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { MessageKey, useMessages } from '@loomtiq/ui/shell';
import { fieldsFromIssues, refusalSentence, type WriteFailureBody } from '@loomtiq/write/envelope';
import {
  declaredUnitsOf,
  lineQuantityOf,
  packageFieldKey,
  type ChosenLine,
  type PackageField,
  type PackageRules,
} from './declared-packages-logic';
import { purchasingErrorKey, purchasingErrorText } from './purchasing-error-messages';
import { lineUnitOf, quantityProblem } from './quantity-entry';

type Messages = ReturnType<typeof useMessages>;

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

/** What stopped the receipt: at a header field, an order line (by its id) or a package's field, or as one line above the form. */
export interface EntryProblems {
  fields: Readonly<Partial<Record<keyof ReceiptHeader, string>>>;
  lines: Readonly<Record<string, string>>;
  /** By `packageFieldKey` and `attributeFieldKey`. */
  packages: Readonly<Record<string, string>>;
  general: string | null;
}

export const noProblems: EntryProblems = {
  fields: {},
  lines: {},
  packages: {},
  general: null,
};

/** What is still open after the other live expected receipts, or blank when they declare all of it. */
export function prefilledQuantity(line: OpenOrderLine): string {
  const left = subtractDecimal(line.openQuantity.value, line.declaredOnOtherExpectedReceipts.value);
  return compareDecimal(left, '0') > 0 ? left : '';
}

function lineProblem({ line, typed, packages }: ChosenLine, t: Messages): string | null {
  if (packages.length > purchasingLimits.declaredUnitsPerLineMax) {
    return t('purchasing.newExpectedReceipt.error.packagesMax', {
      max: purchasingLimits.declaredUnitsPerLineMax,
    });
  }
  // A line with packages declares their sum, and each package shows its own problems.
  return packages.length > 0 ? null : quantityProblem(typed, lineUnitOf(line), t);
}

/** The quantity problem of each chosen line that has one, by the order line's id. */
export function quantityProblemsOf(
  chosenLines: readonly ChosenLine[],
  t: Messages,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    chosenLines.flatMap((chosen) => {
      const problem = lineProblem(chosen, t);
      return problem === null ? [] : [[chosen.line.purchaseOrderLineId, problem]];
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
  packageRules: PackageRules,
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
    lines: chosenLines.map(({ line, ...entry }) => ({
      purchaseOrderLineId: line.purchaseOrderLineId,
      quantity: { value: lineQuantityOf(entry), unit: line.openQuantity.unit },
      supplierLotCode: null,
      units: declaredUnitsOf(entry.packages, line.openQuantity.unit, packageRules),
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

const packageFieldWords = {
  label: 'purchasing.newExpectedReceipt.error.packageNumber',
  typeKey: 'purchasing.newExpectedReceipt.error.packageType',
  lotCode: 'purchasing.newExpectedReceipt.error.tooLong',
  quantity: 'purchasing.newExpectedReceipt.error.quantity',
  netWeight: 'purchasing.newExpectedReceipt.error.quantity',
  grossWeight: 'purchasing.newExpectedReceipt.error.quantity',
} as const satisfies Record<PackageField, MessageKey>;

function isPackageField(name: string | undefined): name is PackageField {
  return name !== undefined && Object.hasOwn(packageFieldWords, name);
}

const LINE_PATH = /^lines[.[](\d+)\]?(?:\.units[.[](\d+)\]?\.(\w+))?/;

/** Reads `lines.0.units.1.grossWeight` and `lines[0].units[1].grossWeight.value`; null for a header field. */
function linePathOf(field: string) {
  const [, linePlace, unitPlace, name] = LINE_PATH.exec(field) ?? [];
  if (linePlace === undefined) {
    return null;
  }
  return {
    lineIndex: Number(linePlace),
    /** A refusal names the attributes as a whole, not one of them, so it shows at the package's type. */
    packagePlace:
      unitPlace === undefined
        ? null
        : { index: Number(unitPlace), field: isPackageField(name) ? name : ('typeKey' as const) },
  };
}

/** Puts each problem where the screen shows that field, or above the form when it has no place. */
function placeProblems(
  found: readonly FieldWords[],
  command: Pick<SaveExpectedReceiptInput, 'lines'>,
): EntryProblems {
  const fields: Partial<Record<keyof ReceiptHeader, string>> = {};
  const lines: Record<string, string> = {};
  const packages: Record<string, string> = {};
  let general: string | null = null;
  for (const { field, words } of found) {
    const path = linePathOf(field);
    const lineId = path && command.lines[path.lineIndex]?.purchaseOrderLineId;
    if (lineId && path.packagePlace) {
      packages[packageFieldKey(lineId, path.packagePlace.index, path.packagePlace.field)] ??= words;
    } else if (lineId) {
      lines[lineId] ??= words;
    } else if (isHeaderField(field)) {
      fields[field] ??= words;
    } else {
      general ??= words;
    }
  }
  return { fields, lines, packages, general };
}

const headerWords = {
  supplierId: 'purchasing.newExpectedReceipt.error.supplier',
  expectedArrivalDate: 'purchasing.newExpectedReceipt.error.arrival',
  supplierDocumentRef: 'purchasing.newExpectedReceipt.error.tooLong',
  vehicleRef: 'purchasing.newExpectedReceipt.error.tooLong',
} as const satisfies Record<keyof ReceiptHeader, MessageKey>;

/** The contract's issue in the clerk's words; the validator's own text is for developers. */
function issueWords(field: string, command: SaveExpectedReceiptInput, t: Messages): string {
  if (isHeaderField(field)) {
    return t(headerWords[field], { max: inventoryCommandLimits.referenceLength });
  }
  const path = linePathOf(field);
  if (path === null) {
    return t('purchasing.newExpectedReceipt.error.lines', { max: inventoryCommandLimits.linesMax });
  }
  if (path.packagePlace !== null) {
    return t(packageFieldWords[path.packagePlace.field], {
      max: inventoryCommandLimits.referenceLength,
    });
  }
  return command.lines[path.lineIndex]?.units.length === 0
    ? t('purchasing.newExpectedReceipt.error.quantity')
    : t('purchasing.newExpectedReceipt.error.packageQuantities');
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
    words: issueWords(field, command, t),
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
