import {
  adjustCommandSchema,
  changeStatusCommandSchema,
  createLocationSchema,
  inventoryCommandLimits,
  inventoryCommandPaths,
  inventoryMovementPaths,
  putAwayCommandSchema,
  receiveCommandSchema,
  receiveResultSchema,
  setInspectionRequiredSchema,
  transferCommandSchema,
} from '../src/inventory-commands';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const kilograms = { value: '2.5', unit: 'KGM' };

const envelope = { commandId: id, businessDate: '2026-11-25' };
const receiveLine = { itemId: id, variantId: null, quantity: kilograms, toLocationId: id };
const stockLine = { stockKeyId: id, quantity: kilograms, toLocationId: id };

const commands = {
  receive: { schema: receiveCommandSchema, body: { ...envelope, lines: [receiveLine] } },
  putAway: { schema: putAwayCommandSchema, body: { ...envelope, lines: [stockLine] } },
  transfer: { schema: transferCommandSchema, body: { ...envelope, lines: [stockLine] } },
  adjust: {
    schema: adjustCommandSchema,
    body: {
      ...envelope,
      reasonCode: 'count_variance',
      lines: [{ stockKeyId: id, quantity: { value: '-2.5', unit: 'KGM' } }],
    },
  },
  changeStatus: {
    schema: changeStatusCommandSchema,
    body: {
      ...envelope,
      reasonCode: 'inspection',
      lines: [
        { stockKeyId: id, quantity: kilograms, toStatus: 'quality_hold', toStatusReason: null },
      ],
    },
  },
};

const everyCommand = Object.entries(commands);

describe('inventory movement commands', () => {
  it('INV-T05 TC1 requires a command id that is a version 7 UUID', () => {
    for (const [name, { schema, body }] of everyCommand) {
      expect(schema.safeParse(body).success, `${name} with a version 7 id`).toBe(true);
      const { commandId: _omitted, ...withoutCommandId } = body;
      expect(schema.safeParse(withoutCommandId).success, `${name} without an id`).toBe(false);
      expect(
        schema.safeParse({ ...body, commandId: 'not-a-uuid' }).success,
        `${name} non-UUID`,
      ).toBe(false);
      expect(
        schema.safeParse({ ...body, commandId: versionFourId }).success,
        `${name} version 4`,
      ).toBe(false);
    }
  });

  it('INV-T05 TC2 takes a device id and a sequence together, with the sequence from 1', () => {
    const { schema, body } = commands.receive;
    expect(schema.safeParse({ ...body, device: { deviceId: id, sequence: 1 } }).success).toBe(true);
    expect(schema.safeParse({ ...body, device: { deviceId: id } }).success).toBe(false);
    expect(schema.safeParse({ ...body, device: { sequence: 3 } }).success).toBe(false);
    expect(schema.safeParse({ ...body, device: { deviceId: id, sequence: 0 } }).success).toBe(
      false,
    );
  });

  it('INV-T05 TC3 keeps quantities exact: no numbers, no zero or negative where stock only moves, a signed non-zero change for an adjustment', () => {
    const quantityOf = (body: object, value: unknown) => ({
      ...body,
      lines: [{ ...(body as { lines: object[] }).lines[0], quantity: { value, unit: 'KGM' } }],
    });
    for (const name of ['receive', 'putAway', 'transfer', 'changeStatus'] as const) {
      const { schema, body } = commands[name];
      expect(schema.safeParse(quantityOf(body, 2.5)).success, `${name} number`).toBe(false);
      expect(schema.safeParse(quantityOf(body, '0')).success, `${name} zero`).toBe(false);
      expect(schema.safeParse(quantityOf(body, '0.0')).success, `${name} zero decimal`).toBe(false);
      expect(schema.safeParse(quantityOf(body, '-1')).success, `${name} negative`).toBe(false);
      expect(schema.safeParse(quantityOf(body, '0.5')).success, `${name} half`).toBe(true);
    }
    const { schema, body } = commands.adjust;
    expect(schema.safeParse(quantityOf(body, '0')).success).toBe(false);
    expect(schema.safeParse(quantityOf(body, '-0.0')).success).toBe(false);
    expect(schema.safeParse(quantityOf(body, -2.5)).success).toBe(false);
    expect(schema.safeParse(quantityOf(body, '-2.5')).success).toBe(true);
    expect(schema.safeParse(quantityOf(body, '2.5')).success).toBe(true);
  });

  it('INV-T05 TC4 takes the business date as a plain date and nothing else', () => {
    for (const [name, { schema, body }] of everyCommand) {
      expect(schema.safeParse(body).success, `${name} 2026-11-25`).toBe(true);
      expect(
        schema.safeParse({ ...body, businessDate: '2026-11-25T09:30:00Z' }).success,
        `${name} instant`,
      ).toBe(false);
      expect(
        schema.safeParse({ ...body, businessDate: '2026-13-01' }).success,
        `${name} month 13`,
      ).toBe(false);
      const { businessDate: _omitted, ...withoutDate } = body;
      expect(schema.safeParse(withoutDate).success, `${name} no date`).toBe(false);
    }
  });

  it('INV-T05 TC5 requires a reason for an adjustment and a status change, and none for a receipt', () => {
    for (const name of ['adjust', 'changeStatus'] as const) {
      const { schema, body } = commands[name];
      const { reasonCode: _omitted, ...withoutReason } = body;
      expect(schema.safeParse(withoutReason).success, `${name} no reason`).toBe(false);
      expect(
        schema.safeParse({ ...body, reasonCode: 'Count Variance' }).success,
        `${name} not a code`,
      ).toBe(false);
    }
    expect(receiveCommandSchema.safeParse(commands.receive.body).success).toBe(true);
  });

  it('INV-T05 TC6 refuses a command with no lines or with one more than the limit', () => {
    for (const [name, { schema, body }] of everyCommand) {
      const [line] = body.lines;
      const atLimit = Array.from({ length: inventoryCommandLimits.linesMax }, () => line);
      expect(schema.safeParse({ ...body, lines: [] }).success, `${name} none`).toBe(false);
      expect(schema.safeParse({ ...body, lines: atLimit }).success, `${name} at limit`).toBe(true);
      expect(
        schema.safeParse({ ...body, lines: [...atLimit, line] }).success,
        `${name} over limit`,
      ).toBe(false);
    }
  });

  it('INV-T05 TC7 requires a receipt line attribute to say where it came from', () => {
    const lotWith = (attribute: object) => ({
      ...commands.receive.body,
      lines: [{ ...receiveLine, lot: { code: 'LOT-7', attributes: [attribute] } }],
    });
    const shade = { code: 'shade', value: 'A2' };
    expect(receiveCommandSchema.safeParse(lotWith(shade)).success).toBe(false);
    expect(receiveCommandSchema.safeParse(lotWith({ ...shade, source: 'supplier' })).success).toBe(
      true,
    );
  });

  it('INV-T05 keeps a note to its limit, a missing source document empty, and the paths in one place', () => {
    const { schema, body } = commands.transfer;
    expect(
      schema.safeParse({ ...body, note: 'x'.repeat(inventoryCommandLimits.noteLength) }).success,
    ).toBe(true);
    expect(
      schema.safeParse({ ...body, note: 'x'.repeat(inventoryCommandLimits.noteLength + 1) })
        .success,
    ).toBe(false);
    expect(receiveCommandSchema.parse(commands.receive.body).sourceDocument).toBeNull();
    expect(inventoryMovementPaths.statusChange).toBe('/v1/inventory/movements/status-change');
  });
});

describe('transfer source document', () => {
  const { body } = commands.transfer;
  const inspectionRequest = { type: 'inspection_request', id, code: 'IR-00001' };

  it('INS-T00a TC4 accepts a transfer with no source document and leaves the key out', () => {
    expect(transferCommandSchema.parse(body)).not.toHaveProperty('sourceDocument');
  });

  it('INS-T00a TC4 accepts a transfer that names an inspection request', () => {
    const parsed = transferCommandSchema.parse({ ...body, sourceDocument: inspectionRequest });
    expect(parsed.sourceDocument).toEqual(inspectionRequest);
  });

  it('INS-T00a TC4 refuses a source document type that is not a code', () => {
    const result = transferCommandSchema.safeParse({
      ...body,
      sourceDocument: { ...inspectionRequest, type: 'Inspection Request' },
    });
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toContain(
      'sourceDocument.type',
    );
  });
});

describe('slice contracts', () => {
  const receiveLineResult = {
    lineId: id,
    itemId: id,
    variantId: null,
    toStockKeyId: id,
    status: 'quality_hold',
    statusReason: 'awaiting_qc',
  };
  const secondLineId = '0199b2a0-7c31-7abc-8def-000000000011';

  it('DEMO-C1 TC1 gives each receive result line its stock key and status, in order', () => {
    const result = receiveResultSchema.parse({
      commandId: id,
      movementId: id,
      lineIds: [id, secondLineId],
      lines: [
        receiveLineResult,
        { ...receiveLineResult, lineId: secondLineId, status: 'available', statusReason: null },
      ],
    });
    expect(result.lines.map((line) => line.lineId)).toEqual([id, secondLineId]);
    const base = { commandId: id, movementId: id, lineIds: [id] };
    const { toStockKeyId: _omitted, ...withoutKey } = receiveLineResult;
    expect(receiveResultSchema.safeParse({ ...base, lines: [withoutKey] }).success).toBe(false);
    expect(
      receiveResultSchema.safeParse({ ...base, lines: [{ ...receiveLineResult, status: 'lost' }] })
        .success,
    ).toBe(false);
  });

  it('DEMO-C1 TC2 defaults the disposition id to null and keeps a given one', () => {
    const body = {
      ...envelope,
      reasonCode: 'released',
      lines: [{ stockKeyId: id, quantity: kilograms, toStatus: 'available', toStatusReason: null }],
    };
    expect(changeStatusCommandSchema.parse(body).dispositionId).toBeNull();
    expect(changeStatusCommandSchema.parse({ ...body, dispositionId: id }).dispositionId).toBe(id);
  });

  it('DEMO-C1 TC3 refuses a bad tracking policy and a bad location', () => {
    expect(
      setInspectionRequiredSchema.safeParse({
        commandId: id,
        itemId: id,
        inspectionRequired: 'yes',
      }).success,
    ).toBe(false);
    const location = {
      commandId: id,
      parentId: null,
      locationType: 'storage',
      code: 'A-1',
      name: 'Rack A',
    };
    expect(createLocationSchema.safeParse(location).success).toBe(true);
    expect(createLocationSchema.safeParse({ ...location, locationType: 'supplier' }).success).toBe(
      false,
    );
    expect(createLocationSchema.safeParse({ ...location, code: 'x'.repeat(41) }).success).toBe(
      false,
    );
    expect(createLocationSchema.safeParse({ ...location, code: '-x' }).success).toBe(false);
    expect(createLocationSchema.safeParse({ ...location, name: '   ' }).success).toBe(false);
  });

  it('DEMO-C1 TC8 shares the location path', () => {
    expect(inventoryCommandPaths.location).toBe('/v1/inventory/locations');
  });
});

describe('receive line hold for inspection', () => {
  const receiveWith = (line: Record<string, unknown>) => ({
    ...envelope,
    lines: [{ ...receiveLine, ...line }],
  });

  it('#828 TC1 keeps the flag when it is sent', () => {
    const [heldLine] = receiveCommandSchema.parse(receiveWith({ holdForInspection: true })).lines;
    const [freeLine] = receiveCommandSchema.parse(receiveWith({ holdForInspection: false })).lines;
    expect(heldLine?.holdForInspection).toBe(true);
    expect(freeLine?.holdForInspection).toBe(false);
  });

  it('#828 TC2 parses a line without the flag and leaves the key out', () => {
    const [line] = receiveCommandSchema.parse(commands.receive.body).lines;
    expect(line).not.toHaveProperty('holdForInspection');
  });

  it('#828 TC3 refuses a flag that is not a boolean', () => {
    for (const holdForInspection of ['true', 1, null]) {
      expect(
        receiveCommandSchema.safeParse(receiveWith({ holdForInspection })).success,
        `holdForInspection ${String(holdForInspection)}`,
      ).toBe(false);
    }
  });

  it('#1540 TC4 leaves the short-life confirmation out when it is not sent, and keeps it when it is', () => {
    const [plainLine] = receiveCommandSchema.parse(commands.receive.body).lines;
    const [confirmedLine] = receiveCommandSchema.parse(
      receiveWith({ shortLifeConfirmed: true }),
    ).lines;

    expect(plainLine).not.toHaveProperty('shortLifeConfirmed');
    expect(confirmedLine?.shortLifeConfirmed).toBe(true);
  });
});

describe('short-life warnings on a receipt', () => {
  const receipt = { commandId: id, movementId: id, lineIds: [], lines: [] };

  it('#1540 TC4 reads a receipt stored without warnings as having none', () => {
    expect(receiveResultSchema.parse(receipt).shortLifeWarnings).toEqual([]);
  });

  it('#1540 TC4 names the line, the lot, its date and the days left, below zero once expired', () => {
    const expiredLot = {
      lineNumber: 1,
      lotCode: 'LOT-1',
      expiryDate: '2026-12-24',
      daysLeft: -1,
    };
    const warned = receiveResultSchema.parse({ ...receipt, shortLifeWarnings: [expiredLot] });

    expect(warned.shortLifeWarnings).toEqual([expiredLot]);
  });
});
