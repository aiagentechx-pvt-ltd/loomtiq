import { PermissionCatalogue } from '@loomtiq/auth';
import {
  completeUpload,
  InMemoryObjectStorage,
  parseObjectKey,
  requestUpload,
  type FilesDeps,
} from '@loomtiq/files';
import type { SeededUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { PurchasingController } from '../../api/purchasing.controller';
import type { PurchasingRequest } from '../../api/request';
import { permissions, saveGoodsReceiptDraftCommand } from '../../index';
import {
  ALL_KEYS,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
} from './command-fixture';
import { draftBody, placeOrder, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};
const storage = new InMemoryObjectStorage();
const catalogue = new PermissionCatalogue();
catalogue.register(permissions);
const OBJECT_URL_PREFIX = 'memory://objects/';
const BYTES = new Uint8Array([1, 2, 3, 4]);
const notFound = { code: 'WRITE-002' };

const filesDeps: FilesDeps = {
  storage,
  presigner: storage,
  scanHook: { scan: () => Promise.resolve({ verdict: 'clean' }) },
  policy: {
    allowedContentTypes: ['image/png', 'text/plain'],
    maxSizeBytes: 1024,
    urlExpirySeconds: 600,
  },
};

/** The client's three steps for one file of the given type. */
async function upload(user: SeededUser, name: string, contentType: string): Promise<string> {
  const caller = await callerWith(user);
  const ticket = await requestUpload(caller, filesDeps, { name, contentType, size: BYTES.length });
  const key = ticket.data.url.slice(OBJECT_URL_PREFIX.length).split('?')[0] ?? '';
  await storage.put(parseObjectKey(key, user.tenantId), BYTES, { contentType });
  await completeUpload(caller, filesDeps, ticket.data.uploadId);
  return ticket.data.uploadId;
}

async function receiptHolding(...photoFileIds: string[]): Promise<string> {
  const at = home();
  const lineIds = await placeOrder(directory, parties);
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    draftBody(parties, lineIds, { photoFileIds }),
  );
  return saved.data.goodsReceiptId;
}

function requestFor(user: SeededUser): PurchasingRequest {
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(ALL_KEYS),
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId: home().branch.id,
    },
  };
}

const controller = () =>
  new PurchasingController({
    db: database.app,
    catalogue,
    resolver: database.resolver,
    ports: optionsFor(home(), directory).ports,
    storage,
  });

/** What the route sends: the status, the headers and the body. */
async function open(goodsReceiptId: string, fileId: string, user = home().user) {
  const headers = new Map<string, string | number>();
  let sent: { status: number; body: Uint8Array } | undefined;
  const response = {
    status: (code: number) => {
      sent = { status: code, body: new Uint8Array() };
      return response;
    },
    setHeader: (name: string, value: string | number) => {
      headers.set(name, value);
      return response;
    },
    end: (body: Uint8Array) => {
      sent = { status: sent?.status ?? 0, body };
    },
  };
  await controller().goodsReceiptPhoto(requestFor(user), { id: goodsReceiptId, fileId }, response);
  return { ...sent, headers };
}

describe('a goods receipt photo is opened', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#69 TC1 sends the stored bytes and type inline, with nosniff', async () => {
    const photo = await upload(home().user, 'dock.png', 'image/png');
    const receiptId = await receiptHolding(photo);
    const sent = await open(receiptId, photo);
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual(BYTES);
    expect(sent.headers.get('content-type')).toBe('image/png');
    expect(sent.headers.get('content-disposition')).toBe(
      `inline; filename="dock.png"; filename*=UTF-8''dock.png`,
    );
    expect(sent.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('#69 TC2 finds nothing for a file of another record or tenant, or one held by none', async () => {
    const mine = await upload(home().user, 'dock.png', 'image/png');
    const receiptId = await receiptHolding(mine);
    const otherReceiptId = await receiptHolding(await upload(home().user, 'side.png', 'image/png'));
    const otherTenant = database.fixture.tenants.find(({ id }) => id !== home().tenant.id);
    const foreign = await upload(otherTenant?.users.corporate ?? home().user, 'x.png', 'image/png');
    const unattached = await upload(home().user, 'loose.png', 'image/png');
    for (const [id, fileId] of [
      [otherReceiptId, mine],
      [receiptId, foreign],
      [receiptId, unattached],
      [receiptId, 'not-a-uuid'],
    ] as const) {
      await expect(open(id, fileId)).rejects.toMatchObject(notFound);
    }
  });

  it('#69 TC2 sends a file that is not an image as a download', async () => {
    const note = await upload(home().user, 'note.txt', 'text/plain');
    const receiptId = await receiptHolding(note);
    const sent = await open(receiptId, note);
    expect(sent.headers.get('content-type')).toBe('text/plain');
    expect(sent.headers.get('content-disposition')).toBe(
      `attachment; filename="note.txt"; filename*=UTF-8''note.txt`,
    );
  });
});
