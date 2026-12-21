import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { labelTemplateSchema, LabelRenderError, renderZpl, type LabelTemplate } from '../src';

type ElementInput = z.input<typeof labelTemplateSchema>['elements'][number];

const template = (elements: ElementInput[]): LabelTemplate =>
  labelTemplateSchema.parse({ widthMm: '50.8', heightMm: '25.4', elements });

const textElement: ElementInput = { type: 'text', field: 'name', xMm: '2', yMm: '3', sizeMm: '4' };

function fieldData(zpl: string): string[] {
  return [...zpl.matchAll(/\^FD(.*?)\^FS/gs)].map((match) => match[1] ?? '');
}

describe('#912 renderZpl', () => {
  it('#912 TC1 converts millimetres to whole dots at 203 dpi', () => {
    const zpl = renderZpl(
      template([
        textElement,
        { type: 'line', xMm: '0', yMm: '10', widthMm: '50.8', heightMm: '0.5' },
      ]),
      { name: 'Item A' },
      { dpi: 203, copies: 1 },
    );
    expect(zpl).toBe('^XA^PW406^LL203^FO16,24^A0N,32^FH^FDItem A^FS^FO0,80^GB406,4,4^FS^PQ1^XZ');
  });

  it('#912 TC1 converts millimetres to whole dots at 300 dpi', () => {
    const zpl = renderZpl(template([textElement]), { name: 'Item A' }, { dpi: 300, copies: 1 });
    expect(zpl).toBe('^XA^PW600^LL300^FO24,35^A0N,47^FH^FDItem A^FS^PQ1^XZ');
  });

  it('#912 TC2 hex-escapes control characters and shows non-ASCII as a question mark', () => {
    const zpl = renderZpl(
      template([textElement]),
      { name: 'a^b~c_d\neé' },
      { dpi: 203, copies: 1 },
    );
    expect(fieldData(zpl)).toEqual(['a_5Eb_7Ec_5Fd_0Ae?']);
  });

  it('#912 TC3 never leaves a raw ^ or ~ between ^FD and ^FS', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (value) => {
        const zpl = renderZpl(template([textElement]), { name: value }, { dpi: 203, copies: 1 });
        const [fieldText] = fieldData(zpl);
        expect(fieldText).not.toMatch(/[\^~]/);
      }),
      { seed: 912, numRuns: 500 },
    );
  });

  it('#912 TC4 refuses a barcode value that is not printable ASCII, naming it', () => {
    const code = template([
      { type: 'code128', field: 'sku', xMm: '1', yMm: '1', widthMm: '50', heightMm: '10' },
    ]);
    const qr = template([{ type: 'qr', field: 'sku', xMm: '1', yMm: '1', sizeMm: '10' }]);
    for (const label of [code, qr]) {
      const attempt = () => renderZpl(label, { sku: 'ABé' }, { dpi: 203, copies: 1 });
      expect(attempt).toThrow(LabelRenderError);
      expect(attempt).toThrow(/value_not_encodable.*ABé/);
    }
  });

  it('#912 TC5 refuses a Code 128 symbol wider than its box', () => {
    const label = template([
      { type: 'code128', field: 'sku', xMm: '0', yMm: '0', widthMm: '20', heightMm: '10' },
    ]);
    // 11 x (10 + 2) + 13 = 145 modules x 2 dots = 290 dots; the box is 160 dots.
    expect(() => renderZpl(label, { sku: '0123456789' }, { dpi: 203, copies: 1 })).toThrow(
      /symbol_too_wide.*0123456789/,
    );
  });

  it('#912 TC5 draws a Code 128 symbol that fits its box', () => {
    const label = template([
      { type: 'code128', field: 'sku', xMm: '0', yMm: '0', widthMm: '40', heightMm: '10' },
    ]);
    const zpl = renderZpl(label, { sku: '0123456789' }, { dpi: 203, copies: 1 });
    expect(zpl).toContain('^BY2^BCN,80,N,N,N^FH^FD0123456789^FS');
  });

  it('#912 TC6 omits a Code 128 element marked onlyIfFits when it is too wide', () => {
    const label = template([
      {
        type: 'code128',
        field: 'sku',
        xMm: '0',
        yMm: '0',
        widthMm: '20',
        heightMm: '10',
        onlyIfFits: true,
      },
    ]);
    expect(renderZpl(label, { sku: '0123456789' }, { dpi: 203, copies: 1 })).toBe(
      '^XA^PW406^LL203^PQ1^XZ',
    );
  });

  it('#912 a longer QR value gets smaller modules, so the symbol stays inside its box', () => {
    const label = template([{ type: 'qr', field: 'code', xMm: '0', yMm: '0', sizeMm: '20' }]);
    const qrOf = (length: number) =>
      renderZpl(label, { code: 'x'.repeat(length) }, { dpi: 203, copies: 1 });
    // The box is 160 dots. 20 characters: 25 modules; 21: 29 modules; 60: 37 modules.
    expect(qrOf(20)).toContain('^BQN,2,6');
    expect(qrOf(21)).toContain('^BQN,2,5');
    expect(qrOf(60)).toContain('^BQN,2,4');
  });

  it.each([
    ['too long for its box', '10', 61],
    ['longer than the largest symbol used', '50', 152],
  ])('#912 refuses a QR value %s, naming it', (_name, sizeMm, length) => {
    const label = template([{ type: 'qr', field: 'code', xMm: '0', yMm: '0', sizeMm }]);
    const code = 'x'.repeat(length);
    expect(() => renderZpl(label, { code }, { dpi: 203, copies: 1 })).toThrow(
      new RegExp(`symbol_too_wide.*${code}`),
    );
  });

  it('#912 TC7 asks for the number of copies', () => {
    const zpl = renderZpl(template([textElement]), { name: 'Item A' }, { dpi: 203, copies: 3 });
    expect(zpl).toContain('^PQ3^XZ');
  });
});
