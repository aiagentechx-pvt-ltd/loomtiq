/** Group separator (ASCII 29) that ends a variable-length field in the raw scanner form. */
export const GS1_GROUP_SEPARATOR = String.fromCharCode(29);

const GTIN_LENGTH = 14;
const SSCC_LENGTH = 18;
const EXPIRY_LENGTH = 6;
const VARIABLE_MAX_LENGTH = 20;
const CHECK_DIGIT_ODD_WEIGHT = 3;
/** A two-digit year this far ahead of the current one belongs to the previous century. */
const CENTURY_WINDOW_YEARS = 50;
const YEARS_PER_CENTURY = 100;

/** Identifiers the parser reads. */
const ID_SSCC = '00';
const ID_GTIN = '01';
const ID_BATCH = '10';
const ID_EXPIRY = '17';
const ID_SERIAL = '21';

/** How many characters an identifier and its value take when the value has a predefined length. */
interface FixedShape {
  readonly identifierLength: number;
  readonly valueLength: number;
}

const SHAPE_SSCC: FixedShape = { identifierLength: 2, valueLength: SSCC_LENGTH };
const SHAPE_TRADE_ITEM: FixedShape = { identifierLength: 2, valueLength: GTIN_LENGTH };
const SHAPE_TRADE_ITEM_VARIANT: FixedShape = { identifierLength: 2, valueLength: 16 };
const SHAPE_DATE: FixedShape = { identifierLength: 2, valueLength: EXPIRY_LENGTH };
const SHAPE_COUNT: FixedShape = { identifierLength: 2, valueLength: 2 };
const SHAPE_MEASURE: FixedShape = { identifierLength: 4, valueLength: 6 };
const SHAPE_LOCATION: FixedShape = { identifierLength: 3, valueLength: 13 };

/**
 * The GS1 General Specifications "predefined length" table, by the first two digits of the
 * identifier. These elements end without a group separator, so the table is the only way to
 * find where the next identifier starts.
 */
const FIXED_SHAPES: Readonly<Record<string, FixedShape>> = {
  '00': SHAPE_SSCC,
  '01': SHAPE_TRADE_ITEM,
  '02': SHAPE_TRADE_ITEM,
  '03': SHAPE_TRADE_ITEM,
  '04': SHAPE_TRADE_ITEM_VARIANT,
  '11': SHAPE_DATE,
  '12': SHAPE_DATE,
  '13': SHAPE_DATE,
  '14': SHAPE_DATE,
  '15': SHAPE_DATE,
  '16': SHAPE_DATE,
  '17': SHAPE_DATE,
  '18': SHAPE_DATE,
  '19': SHAPE_DATE,
  '20': SHAPE_COUNT,
  '31': SHAPE_MEASURE,
  '32': SHAPE_MEASURE,
  '33': SHAPE_MEASURE,
  '34': SHAPE_MEASURE,
  '35': SHAPE_MEASURE,
  '36': SHAPE_MEASURE,
  '41': SHAPE_LOCATION,
};

const VARIABLE_IDENTIFIERS: readonly string[] = [ID_BATCH, ID_SERIAL];

const BRACKETED_START = /^\(\d{2,4}\)/;
const BRACKETED_FIELD = /\((\d{2,4})\)([^(]*)/gy;
/** Symbology identifiers of the GS1 symbologies: GS1-128, DataMatrix, QR Code, DataBar, Composite. */
const SYMBOLOGY_PREFIX = /^\](?:C1|d2|Q3|e0|J1)/;
const IDENTIFIER_PREFIX_LENGTH = 2;
const DIGITS_ONLY = /^\d+$/;
/** GS1 AI encodable character set 82, the characters a batch or serial may hold. */
const AI_CHARACTER_SET_82 = /^[!"%&'()*+,\-./0-9:;<=>?A-Z_a-z]+$/;

export interface Gs1Elements {
  readonly gtin: string | null;
  readonly batch: string | null;
  /** Plain `YYYY-MM-DD` date. */
  readonly expiryDate: string | null;
  readonly sscc: string | null;
  readonly serial: string | null;
  /** Every element in scan order, as read; the expiry stays its raw `YYMMDD`. */
  readonly elements: readonly Gs1Element[];
}

/** One application identifier and its value, as read from the scan. */
interface Gs1Element {
  readonly identifier: string;
  readonly value: string;
}

/** One rule the scanned string breaks, with the identifier and the value that broke it. */
export interface Gs1Problem {
  readonly problem:
    | 'bad_check_digit'
    | 'bad_length'
    | 'bad_characters'
    | 'bad_date'
    | 'unknown_identifier'
    | 'malformed';
  readonly identifier: string;
  readonly value: string;
}

function hasValidCheckDigit(digits: string): boolean {
  const weighted = [...digits].reverse().map((digit, index) => {
    const weight = index % 2 === 0 ? 1 : CHECK_DIGIT_ODD_WEIGHT;
    return Number(digit) * weight;
  });
  return weighted.reduce((sum, part) => sum + part, 0) % 10 === 0;
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const FEBRUARY = 2;
const FEBRUARY_LEAP_DAYS = 29;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === FEBRUARY && isLeapYear(year)) {
    return FEBRUARY_LEAP_DAYS;
  }
  return DAYS_IN_MONTH[month - 1] ?? 0;
}

function expandYear(twoDigitYear: number, referenceYear: number): number {
  const century = Math.floor(referenceYear / YEARS_PER_CENTURY) * YEARS_PER_CENTURY;
  const year = century + twoDigitYear;
  if (year - referenceYear > CENTURY_WINDOW_YEARS) {
    return year - YEARS_PER_CENTURY;
  }
  if (referenceYear - year >= CENTURY_WINDOW_YEARS) {
    return year + YEARS_PER_CENTURY;
  }
  return year;
}

/** `YYMMDD` to `YYYY-MM-DD`; day `00` is the last day of the month. */
function expiryToDate(value: string, referenceYear: number): string | null {
  const year = expandYear(Number(value.slice(0, 2)), referenceYear);
  const month = Number(value.slice(2, 4));
  const day = Number(value.slice(4, 6));
  if (month < 1 || month > 12) {
    return null;
  }
  const lastDay = daysInMonth(year, month);
  const resolvedDay = day === 0 ? lastDay : day;
  if (resolvedDay > lastDay) {
    return null;
  }
  const pad = (part: number, width: number) => String(part).padStart(width, '0');
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(resolvedDay, 2)}`;
}

function bracketedFields(scanned: string): Gs1Element[] | Gs1Problem {
  const fields: Gs1Element[] = [];
  BRACKETED_FIELD.lastIndex = 0;
  let consumed = 0;
  for (
    let match = BRACKETED_FIELD.exec(scanned);
    match !== null;
    match = BRACKETED_FIELD.exec(scanned)
  ) {
    const [whole, identifier = '', value = ''] = match;
    fields.push({ identifier, value });
    consumed += whole.length;
  }
  if (consumed !== scanned.length) {
    return { problem: 'malformed', identifier: '', value: scanned };
  }
  return fields;
}

function rawFields(scanned: string): Gs1Element[] | Gs1Problem {
  const fields: Gs1Element[] = [];
  let position = 0;
  while (position < scanned.length) {
    if (scanned.charAt(position) === GS1_GROUP_SEPARATOR) {
      position += 1;
      continue;
    }
    const prefix = scanned.slice(position, position + IDENTIFIER_PREFIX_LENGTH);
    const shape = FIXED_SHAPES[prefix];
    if (shape !== undefined) {
      const valueStart = position + shape.identifierLength;
      const valueEnd = valueStart + shape.valueLength;
      fields.push({
        identifier: scanned.slice(position, valueStart),
        value: scanned.slice(valueStart, valueEnd),
      });
      position = valueEnd;
      continue;
    }
    const valueStart = position + IDENTIFIER_PREFIX_LENGTH;
    if (!VARIABLE_IDENTIFIERS.includes(prefix)) {
      return {
        problem: 'unknown_identifier',
        identifier: prefix,
        value: scanned.slice(valueStart),
      };
    }
    const separatorAt = scanned.indexOf(GS1_GROUP_SEPARATOR, valueStart);
    const valueEnd = separatorAt === -1 ? scanned.length : separatorAt;
    fields.push({ identifier: prefix, value: scanned.slice(valueStart, valueEnd) });
    position = valueEnd;
  }
  return fields;
}

function checkFixedField({ identifier, value }: Gs1Element, shape: FixedShape): Gs1Problem | null {
  if (value.length !== shape.valueLength) {
    return { problem: 'bad_length', identifier, value };
  }
  if (!DIGITS_ONLY.test(value)) {
    return { problem: 'bad_characters', identifier, value };
  }
  const hasCheckDigit = identifier === ID_GTIN || identifier === ID_SSCC;
  if (hasCheckDigit && !hasValidCheckDigit(value)) {
    return { problem: 'bad_check_digit', identifier, value };
  }
  return null;
}

function checkField(field: Gs1Element): Gs1Problem | null {
  const { identifier, value } = field;
  const shape = FIXED_SHAPES[identifier.slice(0, IDENTIFIER_PREFIX_LENGTH)];
  if (shape !== undefined) {
    const isWellFormed =
      identifier.length === shape.identifierLength && DIGITS_ONLY.test(identifier);
    return isWellFormed
      ? checkFixedField(field, shape)
      : { problem: 'unknown_identifier', identifier, value };
  }
  if (!VARIABLE_IDENTIFIERS.includes(identifier)) {
    return { problem: 'unknown_identifier', identifier, value };
  }
  if (value.length === 0 || value.length > VARIABLE_MAX_LENGTH) {
    return { problem: 'bad_length', identifier, value };
  }
  if (!AI_CHARACTER_SET_82.test(value)) {
    return { problem: 'bad_characters', identifier, value };
  }
  return null;
}

/**
 * The part of a scan that holds GS1 elements, or `null` when the scan carries no GS1 marker:
 * the bracketed form, a symbology identifier (`]C1`, `]d2`, ...) or a leading group separator
 * (FNC1 in first position). A digit-first internal code is never read as GS1.
 */
function gs1Body(scanned: string): string | null {
  if (BRACKETED_START.test(scanned)) {
    return scanned;
  }
  const symbology = SYMBOLOGY_PREFIX.exec(scanned);
  if (symbology !== null) {
    return scanned.slice(symbology[0].length);
  }
  if (scanned.startsWith(GS1_GROUP_SEPARATOR)) {
    return scanned.slice(GS1_GROUP_SEPARATOR.length);
  }
  return null;
}

/**
 * Splits a scanned GS1 string into the identifiers loomtiq uses, and lists every element as
 * read. The bracketed form `(01)...` is GS1; the raw form must start with a symbology
 * identifier or a group separator, otherwise the string is an internal code and the result is
 * `null`. A problem names the identifier that failed. A two-digit expiry year is read within
 * 50 years of `referenceYear`, which the caller takes from the branch business date (rule 4),
 * not from the UTC instant.
 */
export function parseGs1(scanned: string, referenceYear: number): Gs1Elements | Gs1Problem | null {
  const body = gs1Body(scanned);
  if (body === null) {
    return null;
  }
  const fields = BRACKETED_START.test(body) ? bracketedFields(body) : rawFields(body);
  if (!Array.isArray(fields)) {
    return fields;
  }
  if (fields.length === 0) {
    return { problem: 'malformed', identifier: '', value: scanned };
  }
  const values = new Map<string, string>();
  for (const field of fields) {
    const problem = checkField(field);
    if (problem !== null) {
      return problem;
    }
    const earlier = values.get(field.identifier);
    if (earlier !== undefined && earlier !== field.value) {
      return { problem: 'malformed', identifier: field.identifier, value: field.value };
    }
    values.set(field.identifier, field.value);
  }
  const expiry = values.get(ID_EXPIRY);
  const expiryDate = expiry === undefined ? null : expiryToDate(expiry, referenceYear);
  if (expiry !== undefined && expiryDate === null) {
    return { problem: 'bad_date', identifier: ID_EXPIRY, value: expiry };
  }
  return {
    gtin: values.get(ID_GTIN) ?? null,
    batch: values.get(ID_BATCH) ?? null,
    expiryDate,
    sscc: values.get(ID_SSCC) ?? null,
    serial: values.get(ID_SERIAL) ?? null,
    elements: fields,
  };
}
