import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allocationErrors, handlingUnitErrors, inventoryCommandErrors } from '@loomtiq/contracts';
import {
  describeLots,
  describeStockLife,
  describeStockLines,
  InventoryRefusal,
  lockStockToProduce,
  readEarlierStockKeys,
  readStockAwaitingInspection,
} from '@loomtiq/inventory';
import { readItemsByIds } from '@loomtiq/master-data';
import type { ProductionPorts } from '@loomtiq/production';
import { readStockKeysInOpenRequest } from '@loomtiq/quality';
import { readUnitCodes } from '@loomtiq/reference';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { DEFAULT_EDITION, type Edition } from './edition';
import { apparelEditionAt, editedApparelPack } from './edited-pack-support';
import { topicFileProblems } from './edition-topics';
import { buildModulePorts } from './ports';

vi.mock('@loomtiq/inventory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/inventory')>()),
  describeLots: vi.fn(),
  describeStockLife: vi.fn(),
  describeStockLines: vi.fn(),
  lockStockToProduce: vi.fn(),
  readEarlierStockKeys: vi.fn(),
  readStockAwaitingInspection: vi.fn(),
}));
vi.mock('@loomtiq/master-data', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/master-data')>()),
  readItemsByIds: vi.fn(),
}));
vi.mock('@loomtiq/quality', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/quality')>()),
  readStockKeysInOpenRequest: vi.fn(),
}));
vi.mock('@loomtiq/reference', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/reference')>()),
  readUnitCodes: vi.fn(),
}));

const tx = {} as never;
const LOT_ID = '01900000-0000-7000-8000-0000000000a1';
const ITEM_ID = '01900000-0000-7000-8000-0000000000a2';
const UNIT_ID = '01900000-0000-7000-8000-0000000000a3';
const STOCK_KEY_ID = '01900000-0000-7000-8000-0000000000a4';

function portsOf(edition: Edition = DEFAULT_EDITION) {
  return buildModulePorts({
    db: {} as never,
    resolver: { resolve: () => Promise.reject(new Error('not used')) },
    edition,
  }).production;
}

describe('#1517 what production reads of other modules', () => {
  it('#1517 gives an item its unit code, also an item that is not active', async () => {
    vi.mocked(readItemsByIds).mockResolvedValue([
      {
        id: ITEM_ID,
        code: 'I-1',
        name: 'Item',
        active: false,
        baseUnitId: UNIT_ID,
        baseDecimals: 3,
      },
    ] as never);
    vi.mocked(readUnitCodes).mockResolvedValue(new Map([[UNIT_ID, 'KGM']]));

    const items = await portsOf().lookupItems?.(tx, [ITEM_ID]);

    const expected = { code: 'I-1', active: false, baseUnit: 'KGM', baseDecimals: 3 };
    expect(items?.get(ITEM_ID)).toMatchObject(expected);
  });

  it('#1517 refuses an item whose unit is not found, and names the unit', async () => {
    vi.mocked(readItemsByIds).mockResolvedValue([{ id: ITEM_ID, baseUnitId: UNIT_ID }] as never);
    vi.mocked(readUnitCodes).mockResolvedValue(new Map());

    await expect(portsOf().lookupItems?.(tx, [ITEM_ID])).rejects.toThrow(UNIT_ID);
  });

  it('#1517 gives a lot its measured values, and leaves out a value without a unit', async () => {
    const lot = {
      code: 'L-1',
      manufactureDate: '2026-12-01',
      attributes: [
        { code: 'solids', value: '65.5', unit: 'P1', source: 'measured' },
        { code: 'shade', value: 'pale', source: 'measured' },
      ],
    };
    vi.mocked(describeLots).mockResolvedValue(new Map([[LOT_ID, lot]]) as never);

    const lots = await portsOf().describeLots?.(tx, [LOT_ID]);

    expect(lots?.get(LOT_ID)).toEqual({
      id: LOT_ID,
      code: 'L-1',
      manufactureDate: '2026-12-01',
      attributes: new Map([['solids', { value: '65.5', unit: 'P1' }]]),
    });
  });

  it('#1517 gives stock the expiry date of its lot', async () => {
    const line = {
      stockKeyId: STOCK_KEY_ID,
      branchId: 'branch',
      item: { id: ITEM_ID },
      variant: null,
      location: { id: 'place' },
      status: 'available',
      lot: { id: LOT_ID, code: 'L-1' },
      handlingUnit: null,
      onHand: { value: '5', unit: 'KGM' },
    };
    const life = { lotCode: 'L-1', expiryDate: '2027-03-01', dispatchMinimumLife: null };
    vi.mocked(describeStockLines).mockResolvedValue([line] as never);
    vi.mocked(describeStockLife).mockResolvedValue(new Map([[STOCK_KEY_ID, life]]));

    const stock = await portsOf().lookupStock?.(tx, [STOCK_KEY_ID]);

    expect(stock?.get(STOCK_KEY_ID)).toEqual({
      id: STOCK_KEY_ID,
      branchId: 'branch',
      itemId: ITEM_ID,
      variantId: null,
      placeId: 'place',
      status: 'available',
      lotId: LOT_ID,
      lotCode: 'L-1',
      expiresOn: '2027-03-01',
      handlingUnitId: null,
      onHand: { value: '5', unit: 'KGM' },
    });
  });
});

describe('#1518 the stock of a lot that no inspection covers', () => {
  const EARLIER_KEY_ID = '01900000-0000-7000-8000-0000000000a5';
  const asked = {
    branchId: 'branch',
    lots: [{ itemId: ITEM_ID, variantId: null, lotCode: 'L-1' }],
  };
  const stock = {
    itemId: ITEM_ID,
    variantId: null,
    lotCode: 'L-1',
    stockKeyId: STOCK_KEY_ID,
    handlingUnitCode: null,
  };

  beforeEach(() => {
    vi.mocked(readStockAwaitingInspection).mockResolvedValue([
      { ...stock, onHand: '5.500000', baseUnitId: UNIT_ID },
    ]);
    vi.mocked(readUnitCodes).mockResolvedValue(new Map([[UNIT_ID, 'KGM']]));
    vi.mocked(readEarlierStockKeys).mockResolvedValue(
      new Map([[STOCK_KEY_ID, new Set([EARLIER_KEY_ID])]]),
    );
  });

  it('#1518 gives stock on hold with its quantity and unit when no request is open', async () => {
    vi.mocked(readStockKeysInOpenRequest).mockResolvedValue(new Set());

    expect(await portsOf().uninspectedStockOfLots?.(tx, asked)).toEqual([
      { ...stock, onHand: { value: '5.5', unit: 'KGM' } },
    ]);
  });

  it.each([
    ['its own stock key', STOCK_KEY_ID],
    ['the stock key it had before it was moved', EARLIER_KEY_ID],
  ])('#1518 leaves out stock when an open request names %s', async (_name, requestedKeyId) => {
    vi.mocked(readStockKeysInOpenRequest).mockResolvedValue(new Set([requestedKeyId]));

    expect(await portsOf().uninspectedStockOfLots?.(tx, asked)).toEqual([]);
    expect(await portsOf().stockAwaitingInspection?.(tx, asked)).toHaveLength(1);
  });
});

const NESTED_INVENTORY_COMMANDS = [
  'raiseMaterialRequest',
  'issueAgainstRequest',
  'issueUnitsAgainstRequest',
  'issueToProduction',
  'issueHandlingUnitsToProduction',
  'reportProduction',
  'returnFromProduction',
  'returnHandlingUnitsFromProduction',
  'transferStock',
  'transferHandlingUnits',
  'reverseDocumentMovement',
  'closeMaterialRequest',
  'cancelMaterialRequest',
] as const satisfies readonly (keyof ProductionPorts)[];

describe('#1517 a refusal of an inventory command that production nests', () => {
  /** What production gets when inventory refuses the nested command. */
  function answerOf(command: (typeof NESTED_INVENTORY_COMMANDS)[number], refusal: Error) {
    // The ports take different commands. The refusal comes before any of them is read.
    const port = portsOf()[command] as ((input: never) => Promise<unknown>) | undefined;
    const nested = { executeNested: () => Promise.reject(refusal), branchId: 'branch' };
    return port?.(nested as never).catch((error: unknown) => error);
  }

  it.each(NESTED_INVENTORY_COMMANDS)(
    "#1517 TC2 keeps inventory's code, words, fields and status in %s",
    async (command) => {
      const { code, message } = inventoryCommandErrors.insufficientStock;
      const refusal = new InventoryRefusal(code, 'lines.0.quantity', message, 'key_a has 0');

      const answer = await answerOf(command, refusal);

      expect(answer).toBeInstanceOf(WriteError);
      expect(answer).toMatchObject({ status: 422 });
      expect((answer as WriteError).toBody()).toEqual({ code, message, fields: refusal.fields });
    },
  );

  it("#1517 TC2 keeps inventory's code when the lock before the postings refuses", async () => {
    const { code, message } = handlingUnitErrors.tooLarge;
    const refusal = new InventoryRefusal(code, 'lines.0.handlingUnitId', message, 'HU-1');
    vi.mocked(lockStockToProduce).mockRejectedValue(refusal);

    const answer = portsOf().lockStockToProduce?.({} as never, {} as never);

    await expect(answer).rejects.toMatchObject({ status: 422, refusalCode: code });
  });

  it('#1517 TC2 still names a hold that was let go, which production answers with a retry', async () => {
    const { code, message } = allocationErrors.reservationNotOpen;
    const refusal = new InventoryRefusal(code, 'lines.0.reservationId', message, 'res_a');

    expect(await answerOf('issueAgainstRequest', refusal)).toMatchObject({ refusalCode: code });
  });

  it('#1517 TC2 passes any other error unchanged', async () => {
    const conflict = new WriteError(WriteErrorCode.retryableConflict, 'Send it again.');

    expect(await answerOf('issueToProduction', conflict)).toBe(conflict);
  });
});

describe('#1517 the reasons for a line beyond the recipe', () => {
  const reasons = [{ code: 'reason_a', messageKey: 'pack.sample.reason_a' }];
  let packRoot: string;
  let topicFile: string;

  beforeEach(() => {
    packRoot = editedApparelPack([]);
    mkdirSync(join(packRoot, 'production'));
    topicFile = join(packRoot, 'production', 'production-extra-reasons.json');
  });

  afterEach(() => {
    rmSync(packRoot, { recursive: true, force: true });
  });

  it('#1517 come from the pack, and there are none when the pack has no such file', () => {
    expect(portsOf().extraReasons?.()).toEqual([]);

    writeFileSync(topicFile, JSON.stringify({ reasons }));
    expect(portsOf(apparelEditionAt(packRoot)).extraReasons?.()).toEqual(reasons);
  });

  it('#1517 are checked with the other topics of a pack', () => {
    const topic = {
      topic: 'production/production-extra-reasons.json',
      moduleName: 'production',
      path: topicFile,
    };
    writeFileSync(topicFile, JSON.stringify({ reasons }));
    expect(topicFileProblems(topic)).toEqual([]);

    writeFileSync(topicFile, JSON.stringify({ reasons: [...reasons, ...reasons] }));
    expect(topicFileProblems(topic)).toEqual([expect.stringContaining('listed more than once')]);
  });
});
