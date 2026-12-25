import {
  cancelProductionOrderCommandSchema,
  closeProductionOrderCommandSchema,
  completeProductionOrderCommandSchema,
  productionOrderListQuerySchema,
  productionOrderMessages,
  productionOrderSchema,
  productionOrderStatuses,
  releaseProductionOrderCommandSchema,
  saveProductionOrderCommandSchema,
} from '../src';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';
const instant = '2026-12-25T08:00:00.000Z';
const kilograms = (value: unknown) => ({ value, unit: 'KGM' });
const pieces = (value: string) => ({ value, unit: 'H87' });

const saveBody = {
  commandId: id,
  itemId: id,
  quantity: kilograms('1000'),
  productionPlaceId: id,
  neededBy: '2026-12-30',
  recipeVersionId: id,
};
const orderToChange = { commandId: id, orderId: id, expectedVersion: 2 };

/** The refusals of a save as "path: message"; empty when it is accepted. */
function refusals(command: unknown): string[] {
  const result = saveProductionOrderCommandSchema.safeParse(command);
  return (result.error?.issues ?? []).map((issue) => `${issue.path.join('.')}: ${issue.message}`);
}

describe('save a production order', () => {
  it('#1487 TC1 refuses an order without a recipe version', () => {
    const { recipeVersionId: _omitted, ...withoutVersion } = saveBody;
    expect(refusals(saveBody)).toEqual([]);
    expect(refusals(withoutVersion)).toHaveLength(1);
    expect(refusals(withoutVersion)[0]).toMatch(/^recipeVersionId: /);
  });

  it.each(['0', '0.00', '-5'])('#1487 TC2 refuses a quantity of %s', (value) => {
    expect(refusals({ ...saveBody, quantity: kilograms(value) })[0]).toMatch(/^quantity\.value: /);
  });

  it('#1487 TC2 refuses a needed-by date with a time', () => {
    expect(refusals({ ...saveBody, neededBy: instant })[0]).toMatch(/^neededBy: /);
  });

  it('#1487 TC3 needs a command id on a save', () => {
    expect(refusals({ ...saveBody, commandId: undefined })[0]).toMatch(/^commandId: /);
  });

  it('#1487 makes a new order unless a draft is named, and packs nothing unless told', () => {
    const draft = { orderId: secondId, expectedVersion: 1 };
    expect(saveProductionOrderCommandSchema.parse(saveBody)).toMatchObject({
      draft: null,
      packedOutputs: [],
    });
    expect(saveProductionOrderCommandSchema.parse({ ...saveBody, draft }).draft).toEqual(draft);
  });

  it('#1487 takes packed outputs in whole pieces', () => {
    const packedAs = (value: string) => ({
      ...saveBody,
      packedOutputs: [{ itemId: secondId, quantity: pieces(value) }],
    });
    expect(refusals(packedAs('800'))).toEqual([]);
    expect(refusals(packedAs('800.5'))).toEqual([
      `packedOutputs.0.quantity.value: ${productionOrderMessages.wholePieces}`,
    ]);
  });

  it('#1487 refuses a packed item and variant listed twice', () => {
    const packed = { itemId: secondId, quantity: pieces('10') };
    expect(refusals({ ...saveBody, packedOutputs: [packed, packed] })).toEqual([
      `packedOutputs: ${productionOrderMessages.packedRepeated}`,
    ]);
    const inCapitals = { ...packed, itemId: secondId.toUpperCase() };
    expect(refusals({ ...saveBody, packedOutputs: [packed, inCapitals] })).toEqual([
      `packedOutputs: ${productionOrderMessages.packedRepeated}`,
    ]);
    const variants = [packed, { ...packed, variantId: id }];
    expect(refusals({ ...saveBody, packedOutputs: variants })).toEqual([]);
  });

  it.each([id, id.toUpperCase()])(
    '#1487 refuses the item the order makes as a packed item too, written as %s',
    (itemId) => {
      const packed = { itemId, quantity: pieces('10') };
      expect(refusals({ ...saveBody, packedOutputs: [packed] })).toEqual([
        `packedOutputs: ${productionOrderMessages.packedIsMade}`,
      ]);
    },
  );
});

describe('change the status of a production order', () => {
  it.each([
    ['release', releaseProductionOrderCommandSchema],
    ['complete', completeProductionOrderCommandSchema],
    ['close', closeProductionOrderCommandSchema],
    ['cancel', cancelProductionOrderCommandSchema],
  ])('#1487 TC3 needs the command id, the order id and the version read to %s', (_name, schema) => {
    const command = { ...orderToChange, reasonCode: 'entered_in_error' };
    expect(schema.safeParse(command).success).toBe(true);
    for (const field of ['commandId', 'orderId', 'expectedVersion'] as const) {
      expect(schema.safeParse({ ...command, [field]: undefined }).success).toBe(false);
    }
  });

  it.each([[undefined], ['because']])(
    '#1487 TC4 refuses a cancel with the reason %s',
    (reasonCode) => {
      expect(
        cancelProductionOrderCommandSchema.safeParse({ ...orderToChange, reasonCode }).success,
      ).toBe(false);
    },
  );

  it('#1487 TC5 has the six statuses of ADR-0039', () => {
    expect(productionOrderStatuses).toEqual([
      'draft',
      'released',
      'in_progress',
      'completed',
      'closed',
      'cancelled',
    ]);
  });
});

describe('production order reads', () => {
  const item = { id, code: 'ITEM-A', name: 'Item A' };
  const line = {
    lineId: null,
    lineNo: 1,
    packedOutputNo: null,
    item,
    variant: null,
    stage: null,
    extraReasonCode: null,
    linkAttributeKey: null,
    linkRule: null,
    exact: kilograms('333.33333333'),
    rounded: kilograms('333.333'),
    lowerLimit: kilograms('330'),
    upperLimit: kilograms('336.666'),
    deviations: [],
    dispensed: kilograms('0'),
    finished: null,
  };
  const draftOrder = {
    orderId: id,
    number: null,
    item,
    variant: null,
    quantity: kilograms('1000'),
    status: 'draft',
    neededBy: '2026-12-30',
    version: 1,
    productionPlace: { id, code: 'PRD-1' },
    recipeVersion: { recipeId: id, recipeVersionId: id, versionNumber: 3 },
    materialRequest: null,
    lines: [line],
    residue: { quantity: kilograms('-0.001'), lineNo: 1 },
    outputs: [],
    packingUse: [],
    postings: [],
    history: [],
  };
  const parsesAs = (order: object) => productionOrderSchema.safeParse(order).success;

  it('#1487 TC6 gives yield and loss as quantities with their units', () => {
    const output = {
      outputNo: 1,
      role: 'main',
      item,
      variant: null,
      expected: kilograms('1000'),
      reported: kilograms('996'),
      yield: { value: '99.6', unit: 'P1' },
    };
    const packingUse = {
      kind: 'compared',
      bulkLot: { id, code: 'B-1' },
      expected: kilograms('1000'),
      consumed: kilograms('1004'),
      loss: kilograms('4'),
    };
    const order = { ...draftOrder, outputs: [output], packingUse: [packingUse] };
    expect(productionOrderSchema.parse(order)).toEqual(order);
    const money = { amount: '4', currency: 'EUR' };
    expect(parsesAs({ ...order, packingUse: [{ ...packingUse, loss: money }] })).toBe(false);
    expect(parsesAs({ ...order, outputs: [{ ...output, yield: money }] })).toBe(false);
  });

  it('#1487 TC6 compares each bulk lot alone, and names the attribute that one has no value for', () => {
    const packingUse = [
      {
        kind: 'compared',
        bulkLot: { id, code: 'B-1' },
        expected: kilograms('500'),
        consumed: kilograms('502'),
        loss: kilograms('2'),
      },
      {
        kind: 'not_comparable',
        bulkLot: { id: secondId, code: 'B-2' },
        consumed: kilograms('498'),
        attributeKey: 'density',
      },
    ];
    expect(productionOrderSchema.parse({ ...draftOrder, packingUse }).packingUse).toEqual(
      packingUse,
    );
  });

  it('#1487 gives the reason of a cancel as a code, never as text', () => {
    const cancelled = {
      by: { id, name: 'Planner A' },
      at: instant,
      from: 'released',
      to: 'cancelled',
      reason: 'cancelled',
      reasonCode: 'entered_in_error',
      movementId: null,
    };
    expect(parsesAs({ ...draftOrder, history: [cancelled] })).toBe(true);
    const inWords = { ...cancelled, reasonCode: 'Entered in error' };
    expect(parsesAs({ ...draftOrder, history: [inWords] })).toBe(false);
  });

  it('#1487 TC7 shows the preview lines of a draft', () => {
    expect(productionOrderSchema.parse(draftOrder)).toEqual(draftOrder);
  });

  it('#1487 shows a line linked by a lot attribute without a base quantity', () => {
    const linked = {
      ...line,
      linkAttributeKey: 'density',
      linkRule: 'multiply',
      exact: { value: '800', unit: 'LTR' },
      rounded: null,
      lowerLimit: null,
      upperLimit: null,
    };
    expect(parsesAs({ ...draftOrder, lines: [linked] })).toBe(true);
  });

  it('#1487 shows a deviation of each limit of a line', () => {
    const accepted = { by: { id, name: 'Approver A' }, at: instant, reason: 'Weak lot' };
    const deviations = [
      { ...accepted, side: 'lower' },
      { ...accepted, side: 'upper' },
    ];
    expect(parsesAs({ ...draftOrder, lines: [{ ...line, deviations }] })).toBe(true);
  });

  it('#1487 keeps up to 14 decimals of an exact figure and of the residue', () => {
    const orderWith = (value: string) => ({
      ...draftOrder,
      lines: [{ ...line, exact: kilograms(value) }],
      residue: { quantity: kilograms(`-${value}`), lineNo: 1 },
    });
    expect(parsesAs(orderWith('0.12345678901234'))).toBe(true);
    expect(parsesAs(orderWith('0.123456789012345'))).toBe(false);
  });

  it('#1487 shows what each posting moved', () => {
    const posting = {
      movementId: secondId,
      movementType: 'production_report',
      postedAt: instant,
      businessDate: '2026-12-25',
      postedBy: { id, name: 'Operator A' },
      reasonCode: null,
      sourceDocument: null,
      reversalOf: null,
      lineCount: 1,
      reversedBy: null,
      lines: [
        {
          lineId: id,
          item,
          variant: null,
          from: { locationId: id, code: 'PRD-1', status: 'available' },
          to: { locationId: secondId, code: 'CONSUMED', status: 'available' },
          baseQuantity: kilograms('333'),
          lot: { id, code: 'B-1' },
          handlingUnit: null,
        },
      ],
    };
    const order = { ...draftOrder, postings: [posting] };
    expect(productionOrderSchema.parse(order)).toEqual(order);
  });

  it.each(['exact', 'rounded', 'upperLimit', 'dispensed'])(
    '#1487 TC7 refuses %s given as a JavaScript number',
    (figure) => {
      expect(parsesAs({ ...draftOrder, lines: [{ ...line, [figure]: kilograms(333) }] })).toBe(
        false,
      );
    },
  );

  it('#1487 filters the list by number, status and needed-by dates', () => {
    const query = {
      number: 'PO-1',
      status: 'released',
      neededFrom: '2026-12-01',
      neededTo: '2026-12-31',
    };
    expect(productionOrderListQuerySchema.parse(query)).toEqual({ ...query, pageSize: 50 });
  });

  it('#1487 refuses a needed-by range that ends before it starts', () => {
    const reversed = { neededFrom: '2026-12-31', neededTo: '2026-12-01' };
    expect(productionOrderListQuerySchema.safeParse(reversed).error?.issues[0]?.message).toBe(
      productionOrderMessages.neededDatesReversed,
    );
  });
});
