import { inventoryCommandLimits } from '../src/inventory-commands';
import { shipHandlingUnitsCommandSchema } from '../src/inventory-handling-unit-commands';
import { requestableItemSchema } from '../src/inventory-requestable-items';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';
const envelope = { commandId: id, businessDate: '2026-12-21' };
const sourceDocument = { type: 'dispatch', id, code: 'DSP-00001' };
const shipBody = {
  ...envelope,
  sourceDocument,
  lines: [{ handlingUnitId: id }, { handlingUnitId: secondId }],
};

const failedPaths = (body: unknown) =>
  (shipHandlingUnitsCommandSchema.safeParse(body).error?.issues ?? []).map((issue) =>
    issue.path.join('.'),
  );

describe('finished goods contract additions', () => {
  it.each([
    ['no lines', { ...shipBody, lines: [] }, 'lines'],
    ['no source document', { ...shipBody, sourceDocument: undefined }, 'sourceDocument'],
    ['a null source document', { ...shipBody, sourceDocument: null }, 'sourceDocument'],
    [
      'the same unit twice',
      { ...shipBody, lines: [{ handlingUnitId: id }, { handlingUnitId: id }] },
      'lines',
    ],
    ['no business date', { ...shipBody, businessDate: undefined }, 'businessDate'],
    [
      'more lines than a command takes',
      {
        ...shipBody,
        lines: Array.from({ length: inventoryCommandLimits.linesMax + 1 }, () => ({
          handlingUnitId: crypto.randomUUID(),
        })),
      },
      'lines',
    ],
  ])('FGD-T17 TC2 refuses a ship-units body with %s at its field', (_name, body, path) => {
    expect(failedPaths(body)).toEqual([path]);
  });

  it('FGD-T17 TC2 parses a ship-units body', () => {
    expect(shipHandlingUnitsCommandSchema.safeParse(shipBody).success).toBe(true);
  });

  const expectedContent = { stockKeyId: id, baseQuantity: { value: '2.500000', unit: 'KGM' } };
  const shipExpecting = (expectedContents: unknown) => ({
    ...shipBody,
    lines: [{ handlingUnitId: id, expectedContents }, { handlingUnitId: secondId }],
  });

  it('#981 TC1 keeps what a line expects its unit to hold', () => {
    const body = shipExpecting([expectedContent]);

    expect(shipHandlingUnitsCommandSchema.parse(body)).toEqual(body);
  });

  it('#981 TC1 takes a stock key id written in capitals, as inventory compares ids without case', () => {
    const body = shipExpecting([{ ...expectedContent, stockKeyId: id.toUpperCase() }]);

    expect(shipHandlingUnitsCommandSchema.safeParse(body).success).toBe(true);
  });

  it('#981 TC4 adds nothing to a body that expects no contents', () => {
    const [line] = shipHandlingUnitsCommandSchema.parse(shipBody).lines;

    expect(line).not.toHaveProperty('expectedContents');
  });

  it.each([
    ['an empty list', [], 'lines.0.expectedContents'],
    ['null', null, 'lines.0.expectedContents'],
    [
      'a zero quantity',
      [{ ...expectedContent, baseQuantity: { value: '0', unit: 'KGM' } }],
      'lines.0.expectedContents.0.baseQuantity.value',
    ],
    [
      'a quantity as a number',
      [{ ...expectedContent, baseQuantity: { value: 2.5, unit: 'KGM' } }],
      'lines.0.expectedContents.0.baseQuantity.value',
    ],
    [
      'more keys than a movement takes',
      Array.from({ length: inventoryCommandLimits.linesMax + 1 }, () => expectedContent),
      'lines.0.expectedContents',
    ],
  ])('#981 TC2 refuses expected contents with %s at the field', (_name, contents, path) => {
    expect(failedPaths(shipExpecting(contents))).toEqual([path]);
  });

  const item = { itemId: id, code: 'item_a', name: 'Item A', baseUnit: 'H87' };
  const variant = { id: secondId, code: 'V1', label: 'Variant one' };

  it('FGD-T17 TC3 parses an item row with and without variants and the handling unit flag', () => {
    expect(requestableItemSchema.safeParse(item).success).toBe(true);
    expect(
      requestableItemSchema.safeParse({ ...item, variants: [variant], handlingUnitTracked: true })
        .success,
    ).toBe(true);
    expect(requestableItemSchema.safeParse({ ...item, variants: [] }).success).toBe(true);
  });

  it('FGD-T17 TC3 refuses a variant with no label', () => {
    const { label: _omitted, ...withoutLabel } = variant;
    const result = requestableItemSchema.safeParse({ ...item, variants: [withoutLabel] });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['variants.0.label']);
  });
});
