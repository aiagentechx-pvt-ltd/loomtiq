import { uuidv7 } from '@loomtiq/db';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import {
  closePalletCommand,
  confirmGoodsReceiptCommand,
  discardGoodsReceiptDraftCommand,
  flagPackageIssueCommand,
  recordPackageWeightCommand,
  recordReceivedUnitCommand,
  recordUnloadingCommand,
  saveGoodsReceiptDraftCommand,
  type DatedCommandOptions,
} from '../../index';
import {
  goodsReceiptPackageIssue,
  goodsReceiptPackageWeight,
} from '../../infra/declared-package-schema';
import {
  goodsReceiptPalletClosure,
  goodsReceiptReceivedUnit,
} from '../../infra/received-unit-schema';
import { goodsReceipt, goodsReceiptLine } from '../../infra/schema';
import { goodsReceiptUnloadingEvent } from '../../infra/unloading-schema';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  optionsFor,
  otherBranch,
  readAs,
} from './command-fixture';
import { awaitingQc, FakeInventory } from './fake-inventory';
import { declaredPackageIds, submitWithPackages } from './package-weight-fixture';
import { draftBody, placeOrder, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const PALLET = { code: 'PAL-1', typeKey: 'pallet' };

async function run<Input, Result>(command: CommandDefinition<Input, Result>, body: object) {
  return executeCommand(await callerWith(home().user), command, { commandId: uuidv7(), ...body });
}

interface Draft {
  readonly goodsReceiptId: string;
  readonly saveBody: ReturnType<typeof draftBody>;
  readonly spareBoxId: string;
}

/** A home branch draft of an expected receipt with two boxes: one scanned on a pallet, one not. */
async function draftWithPallet(): Promise<Draft> {
  const lineIds = await placeOrder(directory, parties);
  const expectedReceiptId = await submitWithPackages(directory, parties, lineIds);
  const [scannedBoxId = '', spareBoxId = ''] = await declaredPackageIds();
  const saveBody = draftBody(parties, lineIds, { expectedReceiptId });
  const options = optionsFor(home(), directory);
  const saved = await run(saveGoodsReceiptDraftCommand(options), saveBody);
  const { goodsReceiptId } = saved.data;
  await run(recordReceivedUnitCommand(options), scanBody(goodsReceiptId, scannedBoxId));
  return { goodsReceiptId, saveBody, spareBoxId };
}

function scanBody(goodsReceiptId: string, packageId: string) {
  return {
    businessDate: HOST_BUSINESS_DATE,
    goodsReceiptId,
    packageId,
    attributes: [],
    pallet: PALLET,
  };
}

/** Everything the commands can write about goods receipts. */
function storedReceiving() {
  return readAs(home().user, async (tx) => ({
    receipts: await tx.select().from(goodsReceipt),
    lines: await tx.select().from(goodsReceiptLine),
    units: await tx.select().from(goodsReceiptReceivedUnit),
    closures: await tx.select().from(goodsReceiptPalletClosure),
    weighings: await tx.select().from(goodsReceiptPackageWeight),
    flags: await tx.select().from(goodsReceiptPackageIssue),
    unloading: await tx.select().from(goodsReceiptUnloadingEvent),
  }));
}

type DraftChange = (options: DatedCommandOptions, draft: Draft) => Promise<unknown>;

/** Each command as a request that is right in every way but its branch. */
const CHANGES: readonly (readonly [string, DraftChange])[] = Object.entries({
  save: (options, { goodsReceiptId, saveBody }) =>
    run(saveGoodsReceiptDraftCommand(options), {
      ...saveBody,
      commandId: uuidv7(),
      goodsReceiptId,
      expectedVersion: 1,
    }),
  discard: (options, { goodsReceiptId }) =>
    run(discardGoodsReceiptDraftCommand(options), {
      goodsReceiptId,
      expectedVersion: 1,
      reason: 'Counted twice',
    }),
  'unit scan': (options, { goodsReceiptId, spareBoxId }) =>
    run(recordReceivedUnitCommand(options), scanBody(goodsReceiptId, spareBoxId)),
  'pallet close': (options, { goodsReceiptId }) =>
    run(closePalletCommand(options), {
      businessDate: HOST_BUSINESS_DATE,
      goodsReceiptId,
      palletCode: PALLET.code,
    }),
  weighing: (options, { goodsReceiptId, spareBoxId }) =>
    run(recordPackageWeightCommand(options), {
      businessDate: HOST_BUSINESS_DATE,
      goodsReceiptId,
      packageId: spareBoxId,
      grossWeight: { value: '10', unit: 'KGM' },
      reasonCode: null,
    }),
  'package flag': (options, { goodsReceiptId, spareBoxId }) => {
    const packageIssueReasons = () => [{ code: 'reason_a', label: 'Reason A' }];
    const ports = { ...options.ports, packageIssueReasons };
    return run(flagPackageIssueCommand({ ...options, ports }), {
      businessDate: HOST_BUSINESS_DATE,
      goodsReceiptId,
      packageId: spareBoxId,
      reasonCode: 'reason_a',
    });
  },
  unloading: (options, { goodsReceiptId }) =>
    run(recordUnloadingCommand(options), { goodsReceiptId, action: 'start', reason: null }),
} satisfies Record<string, DraftChange>);

describe('purchasing goods receipt draft of another branch', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#1112 TC1 does not find it on confirm: no number, no stock and no inspection request', async () => {
    const saved = await run(
      saveGoodsReceiptDraftCommand(optionsFor(home(), directory)),
      draftBody(parties, await placeOrder(directory, parties)),
    );
    const { goodsReceiptId } = saved.data;
    const confirmBody = { businessDate: HOST_BUSINESS_DATE, goodsReceiptId, expectedVersion: 1 };
    const inventory = new FakeInventory();
    inventory.landing = () => awaitingQc;

    await expect(
      run(
        confirmGoodsReceiptCommand(optionsFor(otherBranch(), directory, { inventory })),
        confirmBody,
      ),
    ).rejects.toMatchObject({ code: 'WRITE-002' });

    expect((await storedReceiving()).receipts).toMatchObject([{ status: 'draft', number: null }]);
    expect(inventory.receiveCalls).toEqual([]);
    expect(inventory.requestCalls).toEqual([]);

    await run(
      confirmGoodsReceiptCommand(optionsFor(home(), directory, { inventory })),
      confirmBody,
    );
    expect((await storedReceiving()).receipts).toMatchObject([
      { status: 'confirmed', number: 'GRN-00001' },
    ]);
  });

  it.each(CHANGES)(
    '#1112 TC2 does not find it on %s and leaves it unchanged, while its own branch may',
    async (_name, change) => {
      const draft = await draftWithPallet();
      const before = await storedReceiving();

      await expect(change(optionsFor(otherBranch(), directory), draft)).rejects.toMatchObject({
        code: 'WRITE-002',
      });
      expect(await storedReceiving()).toEqual(before);

      await change(optionsFor(home(), directory), draft);
      expect(await storedReceiving()).not.toEqual(before);
    },
  );
});
