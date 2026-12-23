import { describe, expect, it } from 'vitest';
import type { OpenOrderLine } from '@loomtiq/contracts';
import { translate } from '@loomtiq/ui/shell';
import {
  blankReceiptHeader,
  prefilledQuantity,
  quantityProblemsOf,
  refusalProblems,
  saveBodyOf,
} from './new-expected-receipt-logic';
import { openOrderLineSample } from './purchasing-sample';

function sampleLine(changes: Partial<OpenOrderLine> = {}): OpenOrderLine {
  const [first] = openOrderLineSample;
  if (!first) throw new Error('The sample has no open order line.');
  return { ...first.line, ...changes };
}

function problemOf(typed: string, line: OpenOrderLine): string | undefined {
  return quantityProblemsOf([{ line, typed, packages: [] }], translate)[line.purchaseOrderLineId];
}

describe('the quantity of a new expected receipt line', () => {
  it.each([
    { unitDecimals: 0, typed: '12.5', words: 'pcs allows at most 0 decimals.' },
    { unitDecimals: 2, typed: '12.345', words: 'pcs allows at most 2 decimals.' },
  ])(
    '#38 TC4 $typed is refused with the decimals the line allows, $unitDecimals',
    ({ unitDecimals, typed, words }) => {
      expect(problemOf(typed, sampleLine({ unitDecimals }))).toBe(words);
    },
  );

  it('#38 TC4 the same quantity passes once the line allows its decimals', () => {
    expect(problemOf('12.5', sampleLine({ unitDecimals: 1 }))).toBeUndefined();
  });

  it.each(['', '0', '-1', '1,5', '12.', 'abc'])('#38 TC2 "%s" is not a quantity', (typed) => {
    expect(problemOf(typed, sampleLine())).toBe('Enter a number above zero, without separators.');
  });

  it.each([
    { declared: '20', prefilled: '100' },
    { declared: '120', prefilled: '' },
    { declared: '130', prefilled: '' },
  ])(
    '#38 TC3 of 120 open with $declared on other receipts, "$prefilled" is filled in',
    ({ declared, prefilled }) => {
      const declaredOnOtherExpectedReceipts = { value: declared, unit: 'H87' };

      expect(prefilledQuantity(sampleLine({ declaredOnOtherExpectedReceipts }))).toBe(prefilled);
    },
  );
});

describe('a refused save', () => {
  const line = sampleLine();
  const command = {
    commandId: '0199b2a0-7c31-7abc-8def-500000000001',
    ...saveBodyOf(blankReceiptHeader, [{ line, typed: '12', packages: [] }], {
      weightUnit: null,
      packageTypes: [],
    }),
  };
  const refusalAt = (field: string) => ({
    code: 'declared_beyond_tolerance',
    message: 'General words.',
    fields: [{ field, message: 'Field words.' }],
  });
  const words =
    'With what other expected receipts already declare, this line is beyond the open quantity and its tolerance.';

  it.each(['lines.0.quantity', 'lines[0].quantity.value'])(
    '#38 TC7 a refusal at %s is shown at the line',
    (field) => {
      const problems = refusalProblems(refusalAt(field), { command, isOnForm: true }, translate);

      expect(problems.lines).toEqual({ [line.purchaseOrderLineId]: words });
      expect(problems.general).toBeNull();
    },
  );

  it.each(['lines.0.quantity', 'supplierDocumentRef'])(
    '#38 TC7 a refusal at %s is shown above a form that is empty after a reload',
    (field) => {
      const problems = refusalProblems(refusalAt(field), { command, isOnForm: false }, translate);

      expect(problems).toEqual({ fields: {}, lines: {}, packages: {}, general: words });
    },
  );

  it('#38 TC7 the values the server adds to the catalogue text are kept', () => {
    const message = `${words} (10 H87 open, 12 H87 declared)`;
    const refusal = { ...refusalAt(''), fields: [{ field: 'lines.0.quantity', message }] };

    const problems = refusalProblems(refusal, { command, isOnForm: true }, translate);

    expect(problems.lines).toEqual({ [line.purchaseOrderLineId]: message });
  });

  it('#38 TC7 an unknown code shows the message of its field', () => {
    const failure = { ...refusalAt('vehicleRef'), code: 'WRITE-001' };

    const problems = refusalProblems(failure, { command, isOnForm: true }, translate);

    expect(problems.fields).toEqual({ vehicleRef: 'Field words.' });
  });
});
