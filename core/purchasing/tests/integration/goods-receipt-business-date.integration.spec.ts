import { InMemoryObjectStorage } from '@loomtiq/files';
import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { countingDatabase } from '@loomtiq/testing';
import type { PurchasingDeps } from '../../api/deps';
import { PurchasingController } from '../../api/purchasing.controller';
import { permissions } from '../../index';
import {
  createSeries,
  database,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  leftBehind,
  optionsFor,
  requestAt,
} from './command-fixture';
import { FakeInventory } from './fake-inventory';
import { draftBody, placeOrder, storedReceipt, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

interface DraftsToSend {
  /** A stored draft, for the routes that finish one. */
  readonly draftId: string;
  /** The body of a draft that is not saved yet. */
  readonly newDraftBody: ReturnType<typeof draftBody>;
}

const finishBody = (goodsReceiptId: string) => ({
  commandId: uuidv7(),
  goodsReceiptId,
  expectedVersion: 1,
});

const requestAtHome = () => requestAt(home().branch.id);

/** The routes that stamp a goods receipt with the business date. */
const stampingRoutes = [
  {
    name: 'save',
    send: (controller: PurchasingController, { newDraftBody }: DraftsToSend) =>
      controller.saveDraft(requestAtHome(), newDraftBody),
  },
  {
    name: 'confirm',
    send: (controller: PurchasingController, { draftId }: DraftsToSend) =>
      controller.confirm(requestAtHome(), draftId, {
        ...finishBody(draftId),
        businessDate: HOST_BUSINESS_DATE,
      }),
  },
  {
    name: 'discard',
    send: (controller: PurchasingController, { draftId }: DraftsToSend) =>
      controller.discard(requestAtHome(), draftId, {
        ...finishBody(draftId),
        reason: 'Counted twice',
      }),
  },
];

describe('the business date of a goods receipt command', () => {
  let inventory: FakeInventory;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    inventory = new FakeInventory();
  });

  function controllerWith(
    given: Pick<PurchasingDeps, 'businessDateOf'> & Partial<Pick<PurchasingDeps, 'db'>>,
  ): PurchasingController {
    return new PurchasingController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: optionsFor(home(), directory, { inventory }).ports,
      storage: new InMemoryObjectStorage(),
      ...given,
    });
  }

  async function storedAndNewDraft(): Promise<DraftsToSend> {
    const controller = controllerWith({ businessDateOf: async () => HOST_BUSINESS_DATE });
    const stored = draftBody(parties, await placeOrder(directory, parties));
    const saved = await controller.saveDraft(requestAtHome(), stored);
    const newDraftBody = draftBody(parties, await placeOrder(directory, parties));
    return { draftId: saved.data.goodsReceiptId, newDraftBody };
  }

  it.each(stampingRoutes)(
    "#1341 TC1 and #1272 TC2 $name asks for the active branch's date before its transaction starts",
    async ({ send }) => {
      const drafts = await storedAndNewDraft();
      const counting = countingDatabase(database.appUrl, 1);
      const asked: { branchId: string; statementsBefore: number }[] = [];
      const controller = controllerWith({
        db: counting.db,
        businessDateOf: async (branchId) => {
          asked.push({ branchId, statementsBefore: counting.statements() });
          return HOST_BUSINESS_DATE;
        },
      });

      await send(controller, drafts).finally(() => counting.end());

      expect(asked).toEqual([{ branchId: home().branch.id, statementsBefore: 0 }]);
    },
  );

  it.each(stampingRoutes)(
    '#1341 TC3, #20 TC3 and #1272 TC5 $name is refused and stores nothing when the host gives no date',
    async ({ send }) => {
      const drafts = await storedAndNewDraft();
      const before = await leftBehind(home().user);

      await expect(send(controllerWith({}), drafts)).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'businessDate' }],
      });

      expect(inventory.receiveCalls).toHaveLength(0);
      expect((await storedReceipt(drafts.draftId)).receipt).toMatchObject({
        status: 'draft',
        number: null,
      });
      expect(await leftBehind(home().user)).toEqual(before);
    },
  );
});
