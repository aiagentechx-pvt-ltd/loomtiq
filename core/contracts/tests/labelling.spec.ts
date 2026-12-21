import {
  labellingErrors,
  newPalletLabelsCommandSchema,
  printLabelsCommandSchema,
  printResultSchema,
  reprintLabelsCommandSchema,
  savePrinterCommandSchema,
} from '../src/labelling';

const commandId = '0199b2a0-7c31-7abc-8def-000000000010';
const printerId = '0199b2a0-7c31-7abc-8def-000000000011';
const subjectId = '0199b2a0-7c31-7abc-8def-000000000012';

const printer = {
  commandId,
  printerId: null,
  expectedVersion: null,
  name: 'Dock printer',
  host: '192.168.1.20',
  dpi: 203,
  labelWidthMm: 100,
  labelHeightMm: 150,
  active: true,
};

const subjectsOf = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    kind: 'handling_unit',
    id: `0199b2a0-7c31-7abc-8def-${String(index + 100).padStart(12, '0')}`,
  }));

const print = { commandId, printerId, kind: 'unit_face', copies: 1, subjects: subjectsOf(1) };
const reprint = { ...print, reasonCode: 'label_damaged' };

describe('labelling contract', () => {
  it('#911 TC1 accepts an IPv4 printer address and refuses a host name or an IPv6 address', () => {
    expect(savePrinterCommandSchema.safeParse(printer).success).toBe(true);
    expect(savePrinterCommandSchema.safeParse({ ...printer, host: 'printer.local' }).success).toBe(
      false,
    );
    expect(savePrinterCommandSchema.safeParse({ ...printer, host: '::1' }).success).toBe(false);
    expect(savePrinterCommandSchema.safeParse({ ...printer, host: '010.0.0.1' }).success).toBe(
      false,
    );
  });

  it('#911 TC2 refuses a print with 0 or 51 subjects or 6 copies, and accepts 50 subjects and 5 copies', () => {
    expect(printLabelsCommandSchema.safeParse({ ...print, subjects: [] }).success).toBe(false);
    expect(printLabelsCommandSchema.safeParse({ ...print, subjects: subjectsOf(51) }).success).toBe(
      false,
    );
    expect(printLabelsCommandSchema.safeParse({ ...print, copies: 6 }).success).toBe(false);
    expect(
      printLabelsCommandSchema.safeParse({ ...print, copies: 5, subjects: subjectsOf(50) }).success,
    ).toBe(true);
    expect(printLabelsCommandSchema.parse({ ...print, copies: undefined }).copies).toBe(1);
  });

  it('#911 TC2 refuses the same subject listed twice, in any letter case', () => {
    const [subject] = subjectsOf(1);
    const twice = [subject, { ...subject, id: subject?.id.toUpperCase() }];
    expect(printLabelsCommandSchema.safeParse({ ...print, subjects: twice }).success).toBe(false);
  });

  it('#911 TC3 refuses a reprint with no reason code or a malformed one', () => {
    expect(reprintLabelsCommandSchema.safeParse(reprint).success).toBe(true);
    expect(reprintLabelsCommandSchema.safeParse(print).success).toBe(false);
    expect(
      reprintLabelsCommandSchema.safeParse({ ...reprint, reasonCode: 'Label Damaged' }).success,
    ).toBe(false);
  });

  it('#911 TC4 refuses every command without a UUIDv7 commandId', () => {
    const withoutId = (command: object) => ({ ...command, commandId: undefined });
    const notV7 = (command: object) => ({
      ...command,
      commandId: '550e8400-e29b-41d4-a716-446655440000',
    });
    const pallets = { commandId, printerId, count: 2 };
    const cases = [
      [savePrinterCommandSchema, printer],
      [printLabelsCommandSchema, print],
      [reprintLabelsCommandSchema, reprint],
      [newPalletLabelsCommandSchema, pallets],
    ] as const;
    for (const [schema, command] of cases) {
      expect(schema.safeParse(command).success).toBe(true);
      expect(schema.safeParse(withoutId(command)).success).toBe(false);
      expect(schema.safeParse(notV7(command)).success).toBe(false);
    }
    expect(
      printResultSchema.safeParse({
        commandId,
        jobId: subjectId,
        outcome: 'sent',
        labelCount: 1,
        codes: [],
      }).success,
    ).toBe(true);
  });

  it('#911 TC5 gives every refusal code a unique, non-empty code and message', () => {
    const errors = Object.values(labellingErrors);
    expect(errors).toHaveLength(15);
    expect(new Set(errors.map((error) => error.code)).size).toBe(errors.length);
    for (const error of errors) {
      expect(error.code).toMatch(/^[a-z_]+$/);
      expect(error.message.trim()).not.toBe('');
    }
  });
});
