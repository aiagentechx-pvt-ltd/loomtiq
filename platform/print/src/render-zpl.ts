import { ExactDecimal, parseDecimal, roundExact } from '@loomtiq/decimal';
import { escapeFieldData, isPrintableAscii } from './escape';
import type { FieldValues, LabelElement, LabelTemplate } from './template';

const MM_PER_INCH = '25.4';
const CODE128_MODULE_DOTS = 2;
const CODE128_FIXED_MODULES = 13;
const CODE128_MODULES_PER_SYMBOL = 11;
const CODE128_NON_DATA_SYMBOLS = 2;
/** `>` starts an invocation code inside a Code 128 `^FD`, so it cannot be data. */
const CODE128_INVOCATION_CHARACTER = '>';
/** The most characters each QR version holds at error correction Q, from version 1. */
const QR_CAPACITIES = [11, 20, 32, 46, 60, 74, 86, 108, 130, 151];
const QR_VERSION_1_MODULES = 21;
const QR_MODULES_PER_VERSION = 4;
/** One dot per module does not scan reliably. */
const QR_MIN_MAGNIFICATION = 2;
const QR_MAX_MAGNIFICATION = 10;
const MIN_SIZE_DOTS = 1;

export type LabelRenderErrorCode = 'value_not_encodable' | 'symbol_too_wide' | 'value_missing';

export class LabelRenderError extends Error {
  constructor(
    readonly code: LabelRenderErrorCode,
    detail: string,
  ) {
    super(`${code}: ${detail}`);
    this.name = 'LabelRenderError';
  }
}

export interface RenderOptions {
  dpi: number;
  copies: number;
}

function toDots(millimetres: string, dpi: number): number {
  const dots = parseDecimal(millimetres).times(new ExactDecimal(dpi)).div(MM_PER_INCH);
  return Number(roundExact(dots, 0, 'half-up'));
}

function toSizeDots(millimetres: string, dpi: number): number {
  return Math.max(MIN_SIZE_DOTS, toDots(millimetres, dpi));
}

function valueOf(element: Extract<LabelElement, { field: string }>, values: FieldValues): string {
  const value = values[element.field];
  if (value === undefined) {
    throw new LabelRenderError('value_missing', `no value for field "${element.field}"`);
  }
  return value;
}

function assertEncodable(value: string, symbology: string): void {
  if (!isPrintableAscii(value)) {
    throw new LabelRenderError(
      'value_not_encodable',
      `"${value}" is not printable ASCII, so ${symbology} cannot encode it`,
    );
  }
}

function origin(element: LabelElement, dpi: number): string {
  return `^FO${toDots(element.xMm, dpi)},${toDots(element.yMm, dpi)}`;
}

function renderText(
  element: Extract<LabelElement, { type: 'text' }>,
  values: FieldValues,
  dpi: number,
): string {
  const height = toSizeDots(element.sizeMm, dpi);
  return `${origin(element, dpi)}^A0N,${height}^FH^FD${escapeFieldData(valueOf(element, values))}^FS`;
}

function renderCode128(
  element: Extract<LabelElement, { type: 'code128' }>,
  values: FieldValues,
  dpi: number,
): string {
  const value = valueOf(element, values);
  assertEncodable(value, 'Code 128');
  if (value.includes(CODE128_INVOCATION_CHARACTER)) {
    throw new LabelRenderError(
      'value_not_encodable',
      `"${value}" holds "${CODE128_INVOCATION_CHARACTER}", which Code 128 reads as a command`,
    );
  }
  const modules =
    CODE128_MODULES_PER_SYMBOL * (value.length + CODE128_NON_DATA_SYMBOLS) + CODE128_FIXED_MODULES;
  const boxDots = toSizeDots(element.widthMm, dpi);
  if (modules * CODE128_MODULE_DOTS > boxDots) {
    if (element.onlyIfFits) return '';
    throw new LabelRenderError(
      'symbol_too_wide',
      `"${value}" needs ${modules * CODE128_MODULE_DOTS} dots but the box is ${boxDots} dots`,
    );
  }
  const height = toSizeDots(element.heightMm, dpi);
  return `${origin(element, dpi)}^BY${CODE128_MODULE_DOTS}^BCN,${height},N,N,N^FH^FD${escapeFieldData(value)}^FS`;
}

/** The largest dots per module at which the symbol for this value stays inside its box. */
function qrMagnification(value: string, boxDots: number): number {
  const versionIndex = QR_CAPACITIES.findIndex((capacity) => value.length <= capacity);
  const modules = QR_VERSION_1_MODULES + QR_MODULES_PER_VERSION * versionIndex;
  const largest = Math.floor(boxDots / modules);
  if (versionIndex === -1 || largest < QR_MIN_MAGNIFICATION) {
    throw new LabelRenderError(
      'symbol_too_wide',
      `"${value}" (${value.length} characters) does not fit a QR box of ${boxDots} dots`,
    );
  }
  return Math.min(QR_MAX_MAGNIFICATION, largest);
}

function renderQr(
  element: Extract<LabelElement, { type: 'qr' }>,
  values: FieldValues,
  dpi: number,
): string {
  const value = valueOf(element, values);
  assertEncodable(value, 'QR');
  const magnification = qrMagnification(value, toSizeDots(element.sizeMm, dpi));
  return `${origin(element, dpi)}^BQN,2,${magnification}^FH^FDQA,${escapeFieldData(value)}^FS`;
}

function renderLine(element: Extract<LabelElement, { type: 'line' }>, dpi: number): string {
  const width = toSizeDots(element.widthMm, dpi);
  const height = toSizeDots(element.heightMm, dpi);
  return `${origin(element, dpi)}^GB${width},${height},${Math.min(width, height)}^FS`;
}

function renderElement(element: LabelElement, values: FieldValues, dpi: number): string {
  switch (element.type) {
    case 'text':
      return renderText(element, values, dpi);
    case 'code128':
      return renderCode128(element, values, dpi);
    case 'qr':
      return renderQr(element, values, dpi);
    case 'line':
      return renderLine(element, dpi);
  }
}

/** Turn a template in millimetres and field values into one ZPL label job for a printer of `dpi`. */
export function renderZpl(
  template: LabelTemplate,
  values: FieldValues,
  options: RenderOptions,
): string {
  const { dpi, copies } = options;
  const elements = template.elements.map((element) => renderElement(element, values, dpi)).join('');
  return `^XA^PW${toSizeDots(template.widthMm, dpi)}^LL${toSizeDots(template.heightMm, dpi)}${elements}^PQ${copies}^XZ`;
}
