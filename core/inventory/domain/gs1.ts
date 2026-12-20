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

/** Identifiers that are skipped: their value has a fixed length. */
const SKIPPED_FIXED_LENGTHS: Readonly<Record<string, number>> = {
  '02': 14,
  '11': 6,
  '12': 6,
  '13': 6,
  '15': 6,
  '16': 6,
  '20': 2,
};

const FIXED_LENGTHS: Readonly<Record<string, number>> = {
  ...SKIPPED_FIXED_LENGTHS,
  [ID_SSCC]: SSCC_LENGTH,
  [ID_GTIN]: GTIN_LENGTH,
  [ID_EXPIRY]: EXPIRY_LENGTH,
};

const VARIABLE_IDENTIFIERS: readonly string[] = [ID_BATCH, ID_SERIAL];

const BRACKETED_FIELD = /\((\d{2,4})\)([^(]*)/gy;
const RAW_START = /^\d{2}/;
const DIGITS_ONLY = /^\d+$/;
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;

export interface Gs1Elements {
  readonly gtin: string | null;
  readonly batch: string | null;
  /** Plain `YYYY-MM-DD` date. */
  readonly expiryDate: string | null;
  readonly sscc: string | null;
  readonly serial: string | null;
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

type Field = readonly [identifier: string, value: string];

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

function bracketedFields(scanned: string): Field[] | Gs1Problem {
  const fields: Field[] = [];
  BRACKETED_FIELD.lastIndex = 0;
  let consumed = 0;
  for (
    let match = BRACKETED_FIELD.exec(scanned);
    match !== null;
    match = BRACKETED_FIELD.exec(scanned)
  ) {
    const [whole, identifier = '', value = ''] = match;
    fields.push([identifier, value]);
    consumed += whole.length;
  }
  if (consumed !== scanned.length) {
    return { problem: 'malformed', identifier: '', value: scanned };
  }
  return fields;
}

function rawFields(scanned: string): Field[] | Gs1Problem {
  const fields: Field[] = [];
  let position = 0;
  while (position < scanned.length) {
    const identifier = scanned.slice(position, position + 2);
    const valueStart = position + 2;
    const fixedLength = FIXED_LENGTHS[identifier];
    if (fixedLength !== undefined) {
      fields.push([identifier, scanned.slice(valueStart, valueStart + fixedLength)]);
      position = valueStart + fixedLength;
      continue;
    }
    if (!VARIABLE_IDENTIFIERS.includes(identifier)) {
      return { problem: 'unknown_identifier', identifier, value: scanned.slice(valueStart) };
    }
    const separatorAt = scanned.indexOf(GS1_GROUP_SEPARATOR, valueStart);
    const valueEnd = separatorAt === -1 ? scanned.length : separatorAt;
    fields.push([identifier, scanned.slice(valueStart, valueEnd)]);
    position = separatorAt === -1 ? valueEnd : valueEnd + 1;
  }
  return fields;
}

function checkField([identifier, value]: Field): Gs1Problem | null {
  const fixedLength = FIXED_LENGTHS[identifier];
  if (fixedLength === undefined && !VARIABLE_IDENTIFIERS.includes(identifier)) {
    return { problem: 'unknown_identifier', identifier, value };
  }
  if (fixedLength !== undefined) {
    if (value.length !== fixedLength) {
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
  if (value.length === 0 || value.length > VARIABLE_MAX_LENGTH) {
    return { problem: 'bad_length', identifier, value };
  }
  if (!PRINTABLE_ASCII.test(value)) {
    return { problem: 'bad_characters', identifier, value };
  }
  return null;
}

/**
 * Splits a scanned GS1 string, in the bracketed or the raw form, into the identifiers
 * loomtiq uses. Returns `null` when the string is not GS1 (an internal code), or a problem
 * naming the identifier that failed. A two-digit expiry year is read within 50 years of
 * `referenceYear`, which the caller takes from the injected Clock.
 */
export function parseGs1(scanned: string, referenceYear: number): Gs1Elements | Gs1Problem | null {
  const isBracketed = scanned.startsWith('(');
  if (!isBracketed && !RAW_START.test(scanned)) {
    return null;
  }
  const fields = isBracketed ? bracketedFields(scanned) : rawFields(scanned);
  if (!Array.isArray(fields)) {
    return fields;
  }
  const values = new Map<string, string>();
  for (const field of fields) {
    const problem = checkField(field);
    if (problem !== null) {
      return problem;
    }
    values.set(field[0], field[1]);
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
  };
}
