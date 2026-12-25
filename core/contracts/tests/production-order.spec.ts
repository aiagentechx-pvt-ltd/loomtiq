import {
  cancelOrderCommandSchema,
  closeOrderCommandSchema,
  completeOrderCommandSchema,
  orderListQuerySchema,
  orderMessages,
  orderSchema,
  orderStatuses,
  releaseOrderCommandSchema,
  saveOrderCommandSchema,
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
  const result = saveOrderCommandSchema.safeParse(command);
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

  it('#1487 makes a new order unless a draft is named, and packs nothing unless told', () => {
    const draft = { orderId: secondId, expectedVersion: 1 };
    expect(saveOrderCommandSchema.parse(saveBody)).toMatchObject({
      draft: null,
      packedOutputs: [],
    });
    expect(saveOrderCommandSchema.parse({ ...saveBody, draft }).draft).toEqual(draft);
  });

  it('#1487 takes packed outputs in whole pieces', () => {
    const packedAs = (count: string) => ({
      ...saveBody,
      packedOutputs: [{ itemId: secondId, count: pieces(count) }],
    });
    expect(refusals(packedAs('800'))).toEqual([]);
    expect(refusals(packedAs('800.5'))).toEqual([
      `packedOutputs.0.count.value: ${orderMessages.wholePieces}`,
    ]);
  });

  it('#1487 refuses a packed item and variant listed twice', () => {
    const packed = { itemId: secondId, count: pieces('10') };
    expect(refusals({ ...saveBody, packedOutputs: [packed, packed] })).toEqual([
      `packedOutputs: ${orderMessages.packedRepeated}`,
    ]);
    const variants = [packed, { ...packed, variantId: id }];
    expect(refusals({ ...saveBody, packedOutputs: variants })).toEqual([]);
  });
});

describe('change the status of a production order', () => {
  it('#1487 TC3 needs a command id on a save', () => {
    expect(refusals({ ...saveBody, commandId: undefined })[0]).toMatch(/^commandId: /);
  });

  it.each([
    ['release', releaseOrderCommandSchema],
    ['complete', completeOrderCommandSchema],
    ['close', closeOrderCommandSchema],
    ['cancel', cancelOrderCommandSchema],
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
      expect(cancelOrderCommandSchema.safeParse({ ...orderToChange, reasonCode }).success).toBe(
        false,
      );
    },
  );

  it('#1487 TC5 has the six statuses of ADR-0039', () => {
    expect(orderStatuses).toEqual([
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
    exact: kilograms('333.33333333'),
    rounded: kilograms('333.333'),
    lowerLimit: kilograms('330'),
    upperLimit: kilograms('336.666'),
    deviation: null,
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
    packingUse: null,
    postings: [],
    history: [],
  };
  const parsesAs = (order: object) => orderSchema.safeParse(order).success;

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
      expected: kilograms('1000'),
      consumed: kilograms('1004'),
      loss: kilograms('4'),
    };
    const order = { ...draftOrder, outputs: [output], packingUse };
    expect(orderSchema.parse(order)).toEqual(order);
    const money = { amount: '4', currency: 'EUR' };
    expect(parsesAs({ ...order, packingUse: { ...packingUse, loss: money } })).toBe(false);
    expect(parsesAs({ ...order, outputs: [{ ...output, yield: money }] })).toBe(false);
  });

  it('#1487 TC6 names the attribute when packing cannot be compared', () => {
    const packingUse = {
      kind: 'not_comparable',
      consumed: kilograms('1004'),
      attributeKey: 'density',
    };
    expect(orderSchema.parse({ ...draftOrder, packingUse }).packingUse).toEqual(packingUse);
  });

  it('#1487 TC7 shows the preview lines of a draft', () => {
    expect(orderSchema.parse(draftOrder)).toEqual(draftOrder);
  });

  it.each(['exact', 'rounded', 'upperLimit', 'dispensed'])(
    '#1487 TC7 refuses %s given as a JavaScript number',
    (figure) => {
      expect(parsesAs({ ...draftOrder, lines: [{ ...line, [figure]: kilograms(333) }] })).toBe(
        false,
      );
    },
  );

  it('#1487 filters the list by status and needed-by dates in order', () => {
    const query = { status: 'released', neededFrom: '2026-12-01', neededTo: '2026-12-31' };
    expect(orderListQuerySchema.parse(query)).toEqual({ ...query, pageSize: 50 });
    const reversed = { neededFrom: '2026-12-31', neededTo: '2026-12-01' };
    expect(orderListQuerySchema.safeParse(reversed).success).toBe(false);
  });
});
