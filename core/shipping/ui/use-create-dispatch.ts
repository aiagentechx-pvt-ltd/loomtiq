import { useCallback, useState } from 'react';
import type { z } from 'zod';
import {
  createDispatchSchema,
  type CreateDispatchInput,
  type DispatchLineInput,
  type HandlingUnitView,
  type Quantity,
  type StockLine,
} from '@loomtiq/contracts';
import { addDecimal, compareDecimal, parseDecimal } from '@loomtiq/decimal';
import { branchPlainDate, useHeldCommand, useIntentCommandId, useLoaded } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { ShippingApi } from './shipping-api';

export type QuantityProblem = 'not_a_number' | 'too_much';

/** A handling unit as the scan route names it. The web page wires the route; shipping reads no inventory. */
export interface UnitReference {
  handlingUnitId: string;
  code: string;
}

export interface CreateDispatchOptions {
  api: Pick<ShippingApi, 'createDispatch'>;
  /** Available stock lines of one place. Keep the function the same between renders. */
  loadStock: (placeId: string) => Promise<StockLine[]>;
  /** Null when the scanned text names no handling unit. */
  findUnit: (scanned: string) => Promise<UnitReference | null>;
  loadUnit: (unitId: string) => Promise<HandlingUnitView>;
  timeZone: string;
  onCreated: (dispatchId: string) => void;
}

interface Header {
  customerName: string;
  customerReference: string;
  destination: string;
  vehicleRef: string;
  driverName: string;
  sealRef: string;
  deliveryNoteRef: string;
  placeId: string;
}

export type HeaderField = keyof Header;

const blankHeader: Header = {
  customerName: '',
  customerReference: '',
  destination: '',
  vehicleRef: '',
  driverName: '',
  sealRef: '',
  deliveryNoteRef: '',
  placeId: '',
};

/** What the last press left to say: at a header field, at a line (by its key) or as one line above the button. */
interface Notice {
  fields: Readonly<Partial<Record<HeaderField, string>>>;
  lines: Readonly<Record<string, string>>;
  failure: string | null;
}

const noNotice: Notice = { fields: {}, lines: {}, failure: null };

export const unitKey = (unitId: string) => `unit:${unitId}`;
export const stockKey = (stockKeyId: string) => `stock:${stockKeyId}`;

/** Stock that sits in no unit and can be promised. Stock in a unit goes on a dispatch by its unit. */
function looseRowsOf(stock: readonly StockLine[]): StockLine[] {
  return stock.filter((row) => row.handlingUnit === null && row.availableToPromise !== null);
}

/** The codes of the units that hold stock, each once, in the order met. */
export function unitCodesOf(stock: readonly StockLine[]): string[] {
  return [...new Set(stock.flatMap((row) => (row.handlingUnit ? [row.handlingUnit.code] : [])))];
}

/** Why the typed quantity cannot be taken from `available`, or null when it can. */
function quantityProblem(typed: string, available: string): QuantityProblem | null {
  try {
    if (!parseDecimal(typed).gt(0)) {
      return 'not_a_number';
    }
    return compareDecimal(typed, available) > 0 ? 'too_much' : null;
  } catch {
    // Text that is not a decimal is a mistake to show beside the box, not a failure.
    return 'not_a_number';
  }
}

/** Every stock line that goes out with the unit: its own and those of the units nested in it. */
export function heldLinesOf(unit: HandlingUnitView): StockLine[] {
  return [...unit.contents, ...unit.nestedContents];
}

/** The quantities added up per unit of measure. */
export function sumQuantities(quantities: readonly Quantity[]): Quantity[] {
  const totals = new Map<string, string>();
  for (const { value, unit } of quantities) {
    totals.set(unit, addDecimal(totals.get(unit) ?? '0', value));
  }
  return [...totals].map(([unit, value]) => ({ value, unit }));
}

/** A row with nothing typed is not taken, so it has no problem. */
function rowProblem(row: StockLine, typed: Readonly<Record<string, string>>) {
  const text = typed[row.stockKeyId]?.trim() ?? '';
  return text === '' ? null : quantityProblem(text, row.availableToPromise?.value ?? '0');
}

/** What the dispatch carries: every unit whole and the loose quantities typed without a problem. */
function piecesOf(
  units: readonly HandlingUnitView[],
  taken: ReturnType<typeof takenRows>,
  problemOf: (row: StockLine) => QuantityProblem | null,
) {
  return sumQuantities([
    ...units.flatMap(heldLinesOf).map((line) => line.onHand),
    ...taken
      .filter(({ row }) => problemOf(row) === null)
      .map(({ row, text }) => ({ value: text, unit: row.onHand.unit })),
  ]);
}

/** The loose lines the clerk gave a quantity for, with the text typed. */
function takenRows(rows: readonly StockLine[], typed: Readonly<Record<string, string>>) {
  return rows.flatMap((row) => {
    const text = (typed[row.stockKeyId] ?? '').trim();
    return text === '' ? [] : [{ row, text }];
  });
}

function lineInputs(
  units: readonly HandlingUnitView[],
  taken: ReturnType<typeof takenRows>,
): DispatchLineInput[] {
  return [
    ...units.map((unit): DispatchLineInput => ({ kind: 'unit', handlingUnitId: unit.id })),
    ...taken.map(({ row, text }): DispatchLineInput => ({
      kind: 'stock',
      stockKeyId: row.stockKeyId,
      quantity: { value: text, unit: row.onHand.unit },
    })),
  ];
}

function lineKeyOf(line: DispatchLineInput | undefined): string | null {
  if (line === undefined) {
    return null;
  }
  return line.kind === 'unit' ? unitKey(line.handlingUnitId) : stockKey(line.stockKeyId);
}

/** The line a refusal names with a path such as `lines.0.stockKeyId`. */
function refusedLineKey(field: string | undefined, command: CreateDispatchInput): string | null {
  const index = field?.match(/^lines(?:\.|\[)(\d+)\b/)?.[1];
  return index === undefined ? null : lineKeyOf(command.lines[Number(index)]);
}

const headerFields: readonly HeaderField[] = [
  'customerName',
  'customerReference',
  'destination',
  'vehicleRef',
  'driverName',
  'sealRef',
  'deliveryNoteRef',
];

function isHeaderField(name: unknown): name is HeaderField {
  return headerFields.some((field) => field === name);
}

/** Destination, seal and delivery note are not here: left blank, they are sent as null. */
const emptyFieldKeys: Readonly<Partial<Record<HeaderField, MessageKey>>> = {
  vehicleRef: 'shipping.form.error.vehicle',
  driverName: 'shipping.form.error.driver',
  customerName: 'shipping.form.error.customer',
  customerReference: 'shipping.form.error.reference',
};

/** The issue in the clerk's words. The validator's own text is for developers and is never shown. */
function fieldWords(
  field: HeaderField,
  issue: z.core.$ZodIssue,
  t: ReturnType<typeof useMessages>,
): string {
  const emptyKey = emptyFieldKeys[field];
  if (issue.code === 'too_small' && emptyKey !== undefined) {
    return t(emptyKey);
  }
  if (issue.code === 'too_big') {
    return t('shipping.form.error.tooLong', { max: Number(issue.maximum) });
  }
  // The only other rule on these fields is the contract's NUL check. A new rule needs its own words here.
  return t('shipping.form.error.character');
}

function nullIfBlank(text: string): string | null {
  return text.trim() === '' ? null : text.trim();
}

/** The units the clerk added and the loose quantities typed, and what they hold. */
function useDispatchLines(options: CreateDispatchOptions, placeId: string) {
  const { findUnit, loadUnit, loadStock } = options;
  const t = useMessages();
  const [units, setUnits] = useState<readonly HandlingUnitView[]>([]);
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  const [pendingScan, setPendingScan] = useState('');
  const [scanNote, setScanNote] = useState<string | null>(null);
  const loadPlaceStock = useCallback(
    () => (placeId === '' ? Promise.resolve([]) : loadStock(placeId)),
    [loadStock, placeId],
  );
  const stock = useLoaded(loadPlaceStock);
  const loose = looseRowsOf(stock.kind === 'ready' ? stock.value : []);
  const taken = takenRows(loose, typed);
  const problemOf = (row: StockLine) => rowProblem(row, typed);
  const pieces = piecesOf(units, taken, problemOf);

  async function scan(code: string) {
    setScanNote(null);
    try {
      const reference = await findUnit(code);
      if (reference === null) {
        setScanNote(t('shipping.form.unit.notFound', { code }));
      } else if (units.some((unit) => unit.id === reference.handlingUnitId)) {
        setScanNote(t('shipping.form.unit.repeated', { code: reference.code }));
      } else {
        const unit = await loadUnit(reference.handlingUnitId);
        setUnits((before) => [...before, unit]);
      }
    } catch {
      setScanNote(t('shipping.form.unit.scanFailed', { code }));
    }
  }

  return {
    units,
    stock,
    loose,
    taken,
    typed,
    problemOf,
    pieces,
    pendingScan,
    scanNote,
    scan,
    setPendingScan,
    removeUnit: (unitId: string) => {
      setUnits((before) => before.filter((unit) => unit.id !== unitId));
    },
    take: (stockKeyId: string, text: string) => {
      setTyped((before) => ({ ...before, [stockKeyId]: text }));
    },
    clearTaken: () => {
      setTyped({});
    },
  };
}

type DispatchLines = ReturnType<typeof useDispatchLines>;

interface Draft {
  header: Header;
  lines: DispatchLines;
  commandId: (key: string) => string;
  businessDate: string;
  t: ReturnType<typeof useMessages>;
}

/** The command the draft makes, or the notice that says what stops it. */
function checkDraft({ header, lines, commandId, businessDate, t }: Draft) {
  if (lines.pendingScan !== '') {
    const failure = t('shipping.form.error.notEntered', { code: lines.pendingScan });
    return { command: null, notice: { ...noNotice, failure } };
  }
  if (lines.taken.some(({ row }) => lines.problemOf(row) !== null)) {
    return { command: null, notice: { ...noNotice, failure: t('shipping.form.error.quantities') } };
  }
  const body = {
    customerName: header.customerName.trim(),
    customerReference: header.customerReference.trim(),
    destination: nullIfBlank(header.destination),
    vehicleRef: header.vehicleRef.trim(),
    driverName: header.driverName.trim(),
    sealRef: nullIfBlank(header.sealRef),
    deliveryNoteRef: nullIfBlank(header.deliveryNoteRef),
    lines: lineInputs(lines.units, lines.taken),
  };
  const parsed = createDispatchSchema.safeParse({
    commandId: commandId(JSON.stringify(body)),
    businessDate,
    ...body,
  });
  if (parsed.success) {
    return { command: parsed.data, notice: noNotice };
  }
  const fields = Object.fromEntries(
    parsed.error.issues.flatMap((issue) => {
      const field = issue.path[0];
      return isHeaderField(field) ? [[field, fieldWords(field, issue, t)]] : [];
    }),
  );
  const isLinesProblem = parsed.error.issues.some(({ path }) => path[0] === 'lines');
  const failure = isLinesProblem ? t('shipping.form.error.noLines') : null;
  return { command: null, notice: { ...noNotice, fields, failure } };
}

/**
 * What the clerk has typed, the units added and the loose quantities taken, and the one create
 * command that sends them. While a send is on its way, or its result is not known (`held`), the form
 * is locked: the next press sends the held command again, with its id and its business date.
 */
export function useCreateDispatch(options: CreateDispatchOptions) {
  const { api, timeZone, onCreated } = options;
  const t = useMessages();
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<CreateDispatchInput>();
  const [header, setHeader] = useState<Header>(blankHeader);
  const [notice, setNotice] = useState<Notice>(noNotice);
  const [isBusy, setIsBusy] = useState(false);
  const lines = useDispatchLines(options, header.placeId);

  function buildCommand(): CreateDispatchInput | null {
    const businessDate = branchPlainDate(new Date(), timeZone);
    const checked = checkDraft({ header, lines, commandId: ids.commandIdFor, businessDate, t });
    setNotice(checked.notice);
    return checked.command;
  }

  async function submit() {
    const command = held ?? buildCommand();
    if (command === null) {
      return;
    }
    setIsBusy(true);
    try {
      const outcome = await send(command, (sent) => api.createDispatch(sent));
      ids.finish();
      if (outcome.ok) {
        onCreated(outcome.result.dispatchId);
        return;
      }
      const lineKey = refusedLineKey(outcome.failure.fields?.[0]?.field, command);
      setNotice(
        lineKey === null
          ? { ...noNotice, failure: outcome.failure.message }
          : { ...noNotice, lines: { [lineKey]: outcome.failure.message } },
      );
    } catch (error) {
      setNotice({ ...noNotice, failure: notJudgedWords(error) });
    } finally {
      setIsBusy(false);
    }
  }

  return {
    header,
    notice,
    isLocked: isBusy || held !== null,
    isBusy,
    lines,
    changeHeader: (edit: Partial<Header>) => {
      setHeader((before) => ({ ...before, ...edit }));
      if (edit.placeId !== undefined) {
        lines.clearTaken();
      }
    },
    submit,
  };
}
