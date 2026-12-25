import {
  generalIssueCommandSchema,
  inventoryCommandLimits,
  inventoryCommandMessages,
  inventoryMovementPaths,
  issueToProductionCommandSchema,
  openingBalanceCommandSchema,
  placeResultSchema,
  productionReportCommandSchema,
  productionResultSchema,
  receiveCommandSchema,
  returnFromProductionCommandSchema,
  reverseCommandSchema,
  scrapCommandSchema,
  shipCommandSchema,
} from '../src/inventory-commands';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const kilograms = { value: '2.5', unit: 'KGM' };
const envelope = { commandId: id, businessDate: '2026-11-25' };
const sourceDocument = { type: 'dispatch', id, code: 'DN-1' };
const placeLine = { stockKeyId: id, quantity: kilograms, toLocationId: id };
const stockLine = { stockKeyId: id, quantity: kilograms };
const unitCost = { amount: '120', currency: 'LKR', unit: 'KGM' };

const m1Commands = {
  issueToProduction: {
    schema: issueToProductionCommandSchema,
    body: { ...envelope, sourceDocument: null, lines: [placeLine] },
  },
  returnFromProduction: {
    schema: returnFromProductionCommandSchema,
    body: { ...envelope, sourceDocument: null, lines: [placeLine] },
  },
  generalIssue: {
    schema: generalIssueCommandSchema,
    body: { ...envelope, reasonCode: 'sample', lines: [stockLine] },
  },
  ship: {
    schema: shipCommandSchema,
    body: { ...envelope, sourceDocument, lines: [stockLine] },
  },
  scrap: {
    schema: scrapCommandSchema,
    body: { ...envelope, reasonCode: 'damaged', lines: [stockLine] },
  },
  openingBalance: {
    schema: openingBalanceCommandSchema,
    body: {
      ...envelope,
      lines: [
        {
          itemId: id,
          variantId: null,
          quantity: kilograms,
          toLocationId: id,
          status: 'available',
          unitCost,
        },
      ],
    },
  },
  productionReport: {
    schema: productionReportCommandSchema,
    body: {
      ...envelope,
      sourceDocument,
      consumed: [stockLine],
      produced: [
        {
          itemId: id,
          variantId: null,
          quantity: kilograms,
          toLocationId: id,
          status: 'available',
        },
      ],
    },
  },
  reverse: {
    schema: reverseCommandSchema,
    body: { ...envelope, movementId: id, reasonCode: 'posted_in_error' },
  },
} as const;

const everyNewCommand = Object.entries(m1Commands);

function withQuantity(body: { lines: readonly object[] }, quantity: unknown) {
  const [line] = body.lines;
  return {
    ...body,
    lines: [{ ...line, quantity: { value: quantity, unit: 'KGM' } }],
  };
}

const [availableOutput] = m1Commands.productionReport.body.produced;

function reportProducing(line: object) {
  return {
    ...m1Commands.productionReport.body,
    produced: [{ ...availableOutput, ...line }],
  };
}

describe('inventory M1 movement commands', () => {
  it('INV-T21 TC1 parses each new command and refuses a missing command id, a zero or number quantity, and too many lines', () => {
    for (const [name, { schema, body }] of everyNewCommand) {
      expect(schema.safeParse(body).success, `${name} valid`).toBe(true);

      const { commandId: _omitted, ...withoutCommandId } = body;
      expect(schema.safeParse(withoutCommandId).success, `${name} no commandId`).toBe(false);
    }

    for (const name of [
      'issueToProduction',
      'returnFromProduction',
      'generalIssue',
      'ship',
      'scrap',
      'openingBalance',
    ] as const) {
      const { schema, body } = m1Commands[name];
      expect(schema.safeParse(withQuantity(body, '0')).success, `${name} zero quantity`).toBe(
        false,
      );
      expect(schema.safeParse(withQuantity(body, 2.5)).success, `${name} number quantity`).toBe(
        false,
      );
      const [line] = body.lines;
      const overLimit = Array.from({ length: inventoryCommandLimits.linesMax + 1 }, () => line);
      expect(schema.safeParse({ ...body, lines: overLimit }).success, `${name} over linesMax`).toBe(
        false,
      );
    }

    const report = m1Commands.productionReport.body;
    expect(
      productionReportCommandSchema.safeParse({
        ...report,
        consumed: [{ ...stockLine, quantity: { value: '0', unit: 'KGM' } }],
      }).success,
    ).toBe(false);
    expect(
      productionReportCommandSchema.safeParse({
        ...report,
        consumed: [{ ...stockLine, quantity: { value: 2.5, unit: 'KGM' } }],
      }).success,
    ).toBe(false);
    expect(
      productionReportCommandSchema.safeParse({
        ...report,
        consumed: Array.from({ length: inventoryCommandLimits.linesMax }, () => stockLine),
        produced: [report.produced[0]],
      }).success,
    ).toBe(false);
  });

  it('INV-T21 TC2 requires a source document on ship and production report, and accepts null on issue to production', () => {
    expect(
      shipCommandSchema.safeParse({ ...m1Commands.ship.body, sourceDocument: null }).success,
    ).toBe(false);
    expect(
      productionReportCommandSchema.safeParse({
        ...m1Commands.productionReport.body,
        sourceDocument: null,
      }).success,
    ).toBe(false);
    expect(
      issueToProductionCommandSchema.safeParse({
        ...m1Commands.issueToProduction.body,
        sourceDocument: null,
      }).success,
    ).toBe(true);
  });

  it('INV-T21 TC3 refuses an empty production report and accepts consumption or output alone', () => {
    const base = { ...envelope, sourceDocument };
    expect(
      productionReportCommandSchema.safeParse({ ...base, consumed: [], produced: [] }).success,
    ).toBe(false);
    expect(
      productionReportCommandSchema.safeParse({
        ...base,
        consumed: [stockLine],
        produced: [],
      }).success,
    ).toBe(true);
    expect(
      productionReportCommandSchema.safeParse({
        ...base,
        consumed: [],
        produced: m1Commands.productionReport.body.produced,
      }).success,
    ).toBe(true);
  });

  it('INV-T21 TC4 parses place and production results, and keeps receive unchanged', () => {
    expect(
      placeResultSchema.safeParse({
        commandId: id,
        movementId: id,
        lineIds: [id],
        lines: [{ lineId: id, fromStockKeyId: id, toStockKeyId: id }],
      }).success,
    ).toBe(true);
    expect(
      productionResultSchema.safeParse({
        commandId: id,
        movementId: id,
        lineIds: [id],
        consumed: [{ lineId: id, fromStockKeyId: id }],
        produced: [{ lineId: id, itemId: id, toStockKeyId: id }],
      }).success,
    ).toBe(true);

    const receiveBody = {
      ...envelope,
      lines: [{ itemId: id, variantId: null, quantity: kilograms, toLocationId: id }],
    };
    expect(receiveCommandSchema.parse(receiveBody).sourceDocument).toBeNull();
    expect(
      receiveCommandSchema.parse({
        ...receiveBody,
        sourceDocument: { type: 'purchase_order', id, code: 'PO-1' },
      }).sourceDocument,
    ).toEqual({ type: 'purchase_order', id, code: 'PO-1' });
  });

  it('INV-T21 TC5 keeps every movement path unique and under /v1/inventory/movements/', () => {
    const paths = Object.values(inventoryMovementPaths);
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) {
      expect(path.startsWith('/v1/inventory/movements/')).toBe(true);
    }
  });

  it('FGD-T17 TC1 parses a produced line with a handling unit and without one', () => {
    const body = m1Commands.productionReport.body;
    const [producedLine] = body.produced;
    const handlingUnit = {
      code: 'HU-00001',
      typeKey: 'pallet',
      parent: { code: 'HU-00002', typeKey: 'container' },
    };

    const withUnit = productionReportCommandSchema.safeParse({
      ...body,
      produced: [{ ...producedLine, handlingUnit }],
    });
    expect(withUnit.success).toBe(true);
    expect(productionReportCommandSchema.safeParse(body).success).toBe(true);
    expect(withUnit.data?.produced[0]?.handlingUnit?.parent).toEqual(handlingUnit.parent);
  });

  it('#1423 TC1 refuses a status reason on an available produced line at the reason', () => {
    const result = productionReportCommandSchema.safeParse(
      reportProducing({ status: 'available', statusReason: 'retest' }),
    );

    expect(result.error?.issues).toMatchObject([
      {
        path: ['produced', 0, 'statusReason'],
        message: inventoryCommandMessages.statusReasonNeedsHold,
      },
    ]);
  });

  it('#1423 TC2 parses a held produced line with a reason and a lot with its dates', () => {
    const held = {
      status: 'quality_hold',
      statusReason: 'retest',
      lot: { code: 'B-1', manufactureDate: '2026-12-20', expiryDate: '2028-12-20' },
    };

    const report = productionReportCommandSchema.parse(reportProducing(held));

    expect(report.produced).toMatchObject([held]);
  });

  it('#1423 TC3 still parses a produced line with no lot and no reason, and reads the reason as null', () => {
    const report = productionReportCommandSchema.parse(m1Commands.productionReport.body);

    expect(report.produced).toEqual([{ ...availableOutput, statusReason: null }]);
  });
});
