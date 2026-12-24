import { fixedDecimal, parseDecimal } from '@loomtiq/decimal';
import type { Cell, DateFormat, ImportFileSpec, TargetField } from './types';

export type Parsed = { ok: true; value: string } | { ok: false; message: string };

const ok = (value: string): Parsed => ({ ok: true, value });
const fail = (message: string): Parsed => ({ ok: false, message });

const pad = (n: number, w: number): string => String(n).padStart(w, '0');

/** Calendar-checked ISO date, or undefined when the day does not exist. */
function isoDate(y: number, m: number, d: number): string | undefined {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return undefined;
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

function patternFor(format: Exclude<DateFormat, 'serial'>): { re: RegExp; order: ('Y' | 'M' | 'D')[] } {
  const order: ('Y' | 'M' | 'D')[] = [];
  const fixed = format === 'YYYYMMDD';
  const src = format.replace(/YYYY|YY|MM|DD|[^YMD]+/g, (tok) => {
    if (tok === 'YYYY') return order.push('Y'), '(\\d{4})';
    if (tok === 'YY') return order.push('Y'), '(\\d{2})';
    if (tok === 'MM') return order.push('M'), fixed ? '(\\d{2})' : '(\\d{1,2})';
    if (tok === 'DD') return order.push('D'), fixed ? '(\\d{2})' : '(\\d{1,2})';
    return escape(tok);
  });
  return { re: new RegExp(`^${src}$`), order };
}

/** The first day a spreadsheet knows: 1900-01-01. */
const FIRST_SPREADSHEET_DAY = new Date(Date.UTC(1900, 0, 1));

/** Excel 1900 date system. Serial 60 is the non-existent 1900-02-29 and is rejected. */
function fromSerial(serial: number): Parsed {
  if (!Number.isInteger(serial)) return fail(`serial date ${serial} has a time part; only whole days are accepted`);
  if (serial < 1 || serial === 60) return fail(`serial date ${serial} is not a valid date`);
  // Before the phantom leap day the epoch is one day later (serial 1 is 1900-01-01).
  const ms = Date.UTC(1899, 11, serial < 60 ? 31 : 30) + serial * 86_400_000;
  const d = new Date(ms);
  return ok(isoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) as string);
}

/** Parse a date cell using the format the file declares. Never guesses: anything that does not fit is rejected. */
export function parseDateCell(cell: Cell, spec: ImportFileSpec): Parsed {
  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return fail('the date is invalid');
    if (cell.getUTCHours() + cell.getUTCMinutes() + cell.getUTCSeconds() + cell.getUTCMilliseconds() !== 0) {
      return fail('the date has a time part');
    }
    // exceljs reads a 0 or a false in a cell with a date format as 30 Dec 1899.
    if (cell < FIRST_SPREADSHEET_DAY) return fail('a 0 or a date before 1900-01-01 is not a valid date');
    return ok(isoDate(cell.getUTCFullYear(), cell.getUTCMonth() + 1, cell.getUTCDate()) as string);
  }
  if (typeof cell === 'boolean' || cell === null) return fail('the value is not a date');
  const text = String(cell).trim();
  const format = spec.dateFormat;

  if (format === 'serial') {
    return /^\d+(\.\d+)?$/.test(text) ? fromSerial(Number(text)) : fail(`"${text}" is not a serial date number`);
  }
  if (format !== 'YYYYMMDD' && /^\d+(\.\d+)?$/.test(text)) {
    return fail(`"${text}" looks like a spreadsheet serial date, but the file declares ${format}`);
  }
  const { re, order } = patternFor(format);
  const m = re.exec(text);
  if (!m) return fail(`"${text}" does not match the declared format ${format}`);
  const part = (k: 'Y' | 'M' | 'D'): number => Number(m[order.indexOf(k) + 1]);
  let year = part('Y');
  if (format.endsWith('YY') && !format.endsWith('YYYY')) {
    if (spec.twoDigitYearPivot === undefined) {
      return fail(`"${text}" has a two-digit year and the file declares no twoDigitYearPivot`);
    }
    year += year < spec.twoDigitYearPivot ? 2000 : 1900;
  }
  const iso = isoDate(year, part('M'), part('D'));
  return iso ? ok(iso) : fail(`"${text}" is not a real calendar date in format ${format}`);
}

const WESTERN_GROUPING = /^\d{1,3}(?:G\d{3})+$/;
const INDIAN_GROUPING = /^\d{1,2}(?:G\d{2})*G\d{3}$/;

/**
 * Parse a decimal cell using the declared decimal separator. The other separator is only
 * accepted as proper digit grouping (1,234,567 or 12,34,567). More decimal places than
 * `field.scale` are rejected, never rounded. Returns a plain decimal string.
 */
export function parseDecimalCell(cell: Cell, spec: ImportFileSpec, field: TargetField): Parsed {
  if (typeof cell === 'boolean' || cell instanceof Date || cell === null) return fail('the value is not a number');
  let text: string;
  if (typeof cell === 'number') {
    if (!Number.isFinite(cell) || /e/i.test(String(cell))) return fail(`${cell} cannot be read as an exact decimal`);
    text = String(cell);
  } else {
    const raw = cell.trim();
    const dec = spec.decimalSeparator;
    const group = dec === '.' ? ',' : '.';
    const sign = raw.startsWith('-') ? '-' : '';
    const body = raw.replace(/^[-+]/, '');
    const parts = body.split(dec);
    if (parts.length > 2) return fail(`"${raw}" has more than one decimal separator "${dec}"`);
    let integer = parts[0] as string;
    if (integer.includes(group)) {
      const marked = integer.split(group).join('G');
      if (!WESTERN_GROUPING.test(marked) && !INDIAN_GROUPING.test(marked)) {
        return fail(`"${raw}" is ambiguous: the file declares "${dec}" as the decimal separator`);
      }
      integer = integer.split(group).join('');
    }
    const fraction = parts[1];
    if (!/^\d*$/.test(integer) || (fraction !== undefined && !/^\d+$/.test(fraction)) || (integer === '' && fraction === undefined)) {
      return fail(`"${raw}" is not a number`);
    }
    text = `${sign}${integer.replace(/^0+(?=\d)/, '') || '0'}${fraction !== undefined ? `.${fraction}` : ''}`;
  }
  try {
    parseDecimal(text);
    if (field.scale === undefined) return ok(text);
    return ok(fixedDecimal(text, field.precision ?? 20, field.scale, field.label ?? field.name));
  } catch (error) {
    return fail((error as Error).message);
  }
}
