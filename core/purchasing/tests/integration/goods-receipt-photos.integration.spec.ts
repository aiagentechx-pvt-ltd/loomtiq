import { purchasingLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import {
  completeUpload,
  InMemoryObjectStorage,
  parseObjectKey,
  requestUpload,
  type FilesDeps,
} from '@loomtiq/files';
import { asUser, type SeededUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { saveGoodsReceiptDraftCommand } from '../../index';
import { attachReceiptPhotos } from '../../application/goods-receipt-photos';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readerFor,
} from './command-fixture';
import { draftBody, placeOrder, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};
const storage = new InMemoryObjectStorage();
const PHOTO = 'image/png';
const PHOTO_SIZE = 4;
const OBJECT_URL_PREFIX = 'memory://objects/';
const refusedAttachments = { code: 'WRITE-001', fields: [{ field: 'attachments' }] };

function filesDeps(): FilesDeps {
  return {
    storage,
    presigner: storage,
    scanHook: { scan: () => Promise.resolve({ verdict: 'clean' }) },
    policy: { allowedContentTypes: [PHOTO], maxSizeBytes: 1024, urlExpirySeconds: 600 },
  };
}

/** The client's three steps: ask for a URL, send the bytes, complete. A mismatched size is rejected. */
async function upload(
  user: SeededUser,
  options: { finish?: boolean; sentBytes?: number } = {},
): Promise<string> {
  const { finish = true, sentBytes = PHOTO_SIZE } = options;
  const caller = await callerWith(user);
  const ticket = await requestUpload(caller, filesDeps(), {
    name: 'dock.png',
    contentType: PHOTO,
    size: PHOTO_SIZE,
  });
  if (!finish) {
    return ticket.data.uploadId;
  }
  const key = ticket.data.url.slice(OBJECT_URL_PREFIX.length).split('?')[0] ?? '';
  await storage.put(parseObjectKey(key, user.tenantId), new Uint8Array(sentBytes), {
    contentType: PHOTO,
  });
  const completing = completeUpload(caller, filesDeps(), ticket.data.uploadId);
  if (sentBytes === PHOTO_SIZE) {
    await completing;
  } else {
    await expect(completing).rejects.toMatchObject({ code: 'WRITE-001' });
  }
  return ticket.data.uploadId;
}

async function saveDraft(body: object) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    body,
  );
}

function read(id: string) {
  return readGoodsReceipt(readerFor(home().user, directory), id);
}

const damaged = (photoFileIds: string[]) => ({
  kind: 'damaged',
  quantity: { value: '2', unit: 'EA' },
  reasonCode: 'broken',
  disposition: 'return',
  note: null,
  photoFileIds,
});

describe('purchasing goods receipt photos', () => {
  let lineIds: string[];

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    lineIds = await placeOrder(directory, parties);
  });

  it('#66 TC1 attaches the uploads and reads back the same ids', async () => {
    const first = await upload(home().user);
    const second = await upload(home().user);
    const saved = await saveDraft(draftBody(parties, lineIds, { photoFileIds: [first, second] }));
    const receipt = await read(saved.data.goodsReceiptId);
    expect([...receipt.photoFileIds].sort()).toEqual([first, second].sort());
  });

  it('#66 TC2 saves again with the same ids and attaches nothing twice', async () => {
    const photo = await upload(home().user);
    const first = await saveDraft(draftBody(parties, lineIds, { photoFileIds: [photo] }));
    const again = await saveDraft(
      draftBody(parties, lineIds, {
        goodsReceiptId: first.data.goodsReceiptId,
        expectedVersion: 1,
        photoFileIds: [photo],
      }),
    );
    expect(again.data.version).toBe(2);
    expect((await read(first.data.goodsReceiptId)).photoFileIds).toEqual([photo]);
  });

  it('#66 TC3 refuses a photo that is pending, rejected, someone else’s or already used', async () => {
    const pending = await upload(home().user, { finish: false });
    const rejected = await upload(home().user, { sentBytes: 5 });
    const colleague = home().tenant.users.company[0];
    if (!colleague) {
      throw new Error('the fixture needs a second user');
    }
    const someoneElses = await upload(colleague);
    const used = await upload(home().user);
    await saveDraft(draftBody(parties, lineIds, { photoFileIds: [used] }));
    for (const photo of [pending, rejected, someoneElses, used]) {
      await expect(
        saveDraft(draftBody(parties, lineIds, { photoFileIds: [photo] })),
      ).rejects.toMatchObject(refusedAttachments);
    }
  });

  it('#66 TC4 reads each discrepancy’s photos on that discrepancy only', async () => {
    const first = await upload(home().user);
    const second = await upload(home().user);
    const base = draftBody(parties, lineIds);
    const [firstLine, secondLine] = base.lines;
    const saved = await saveDraft({
      ...base,
      lines: [
        {
          ...firstLine,
          discrepancies: [damaged([first, second]), { ...damaged([]), reasonCode: 'count' }],
        },
        secondLine,
      ],
    });
    const receipt = await read(saved.data.goodsReceiptId);
    const [withPhotos, withoutPhotos] = receipt.lines[0]?.discrepancies ?? [];
    expect([...(withPhotos?.photoFileIds ?? [])].sort()).toEqual([first, second].sort());
    expect(withoutPhotos?.photoFileIds).toEqual([]);
    expect(receipt.lines[1]?.discrepancies).toEqual([]);
    expect(receipt.photoFileIds).toEqual([]);
  });

  it('#66 TC5 refuses another tenant’s file', async () => {
    const photo = await upload(home().user);
    const stranger = database.fixture.tenants[1]?.users.corporate;
    if (!stranger) {
      throw new Error('the fixture needs a second tenant');
    }
    await expect(
      asUser(database, stranger, (tx) =>
        attachReceiptPhotos(tx, {
          auth: { userId: stranger.id },
          goodsReceiptId: uuidv7(),
          photoFileIds: [photo],
        }),
      ),
    ).rejects.toMatchObject(refusedAttachments);
  });

  it('#66 TC6 refuses a save that would pass the photo limit and attaches nothing', async () => {
    const kept = await upload(home().user);
    const saved = await saveDraft(draftBody(parties, lineIds, { photoFileIds: [kept] }));
    const extra: string[] = [];
    for (let count = 0; count < purchasingLimits.photosPerReceiptMax; count += 1) {
      extra.push(await upload(home().user));
    }
    await expect(
      saveDraft(
        draftBody(parties, lineIds, {
          goodsReceiptId: saved.data.goodsReceiptId,
          expectedVersion: 1,
          photoFileIds: extra,
        }),
      ),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'attachments', message: expect.stringContaining('21') }],
    });
    expect((await read(saved.data.goodsReceiptId)).photoFileIds).toEqual([kept]);
    await expect(
      saveDraft(draftBody(parties, lineIds, { photoFileIds: [extra[0]] })),
    ).resolves.toBeTruthy();
  });
});
