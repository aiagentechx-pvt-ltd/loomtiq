import { purchasingLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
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
import { uploadPhoto } from './photo-upload-fixture';
import { draftBody, placeOrder, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};
const refusedAttachments = { code: 'WRITE-001', fields: [{ field: 'attachments' }] };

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
    const first = await uploadPhoto(home().user);
    const second = await uploadPhoto(home().user);
    const saved = await saveDraft(draftBody(parties, lineIds, { photoFileIds: [first, second] }));
    const receipt = await read(saved.data.goodsReceiptId);
    expect([...receipt.photoFileIds].sort()).toEqual([first, second].sort());
  });

  it('#66 TC2 saves again with the same ids and attaches nothing twice', async () => {
    const photo = await uploadPhoto(home().user);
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
    const pending = await uploadPhoto(home().user, { finish: false });
    const rejected = await uploadPhoto(home().user, { sentBytes: 5 });
    const colleague = home().tenant.users.company[0];
    if (!colleague) {
      throw new Error('the fixture needs a second user');
    }
    const someoneElses = await uploadPhoto(colleague);
    const used = await uploadPhoto(home().user);
    await saveDraft(draftBody(parties, lineIds, { photoFileIds: [used] }));
    for (const photo of [pending, rejected, someoneElses, used]) {
      await expect(
        saveDraft(draftBody(parties, lineIds, { photoFileIds: [photo] })),
      ).rejects.toMatchObject(refusedAttachments);
    }
  });

  it('#66 TC4 reads each discrepancy’s photos on that discrepancy only', async () => {
    const first = await uploadPhoto(home().user);
    const second = await uploadPhoto(home().user);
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

  it('#2373 TC3 keeps the photo of a removed discrepancy as one of the receipt’s own', async () => {
    const photo = await uploadPhoto(home().user);
    const base = draftBody(parties, lineIds);
    const [firstLine, secondLine] = base.lines;
    const recorded = { ...firstLine, discrepancies: [damaged([photo])] };
    const saved = await saveDraft({ ...base, lines: [recorded, secondLine] });

    await saveDraft(
      draftBody(parties, lineIds, {
        goodsReceiptId: saved.data.goodsReceiptId,
        expectedVersion: 1,
        photoFileIds: [photo],
      }),
    );

    const receipt = await read(saved.data.goodsReceiptId);
    expect(receipt.lines[0]?.discrepancies).toEqual([]);
    expect(receipt.photoFileIds).toEqual([photo]);
  });

  it('#66 TC5 refuses another tenant’s file', async () => {
    const photo = await uploadPhoto(home().user);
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
    const kept = await uploadPhoto(home().user);
    const saved = await saveDraft(draftBody(parties, lineIds, { photoFileIds: [kept] }));
    const extra: string[] = [];
    for (let count = 0; count < purchasingLimits.photosPerReceiptMax; count += 1) {
      extra.push(await uploadPhoto(home().user));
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
