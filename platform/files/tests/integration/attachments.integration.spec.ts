import { eq } from 'drizzle-orm';
import { withAuditedTransaction } from '@loomtiq/audit';
import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import { WriteError, type WriteCaller } from '@loomtiq/write';
import { attachment } from '../../infra/schema';
import {
  attachToRecord,
  completeUpload,
  FileScanUnavailableError,
  InMemoryObjectStorage,
  listRecordAttachments,
  openRecordAttachment,
  parseObjectKey,
  readUnattached,
  requestUpload,
  type FilesDeps,
  type ScanHook,
  type ScanVerdict,
} from '../../src';

const database = useTestDatabase();
const catalogue = new PermissionCatalogue();
const MIB = 1024 * 1024;
const issuedAt = new Date('2026-11-22T10:00:00.000Z');
const PDF = 'application/pdf';

function tenantOf(index: number) {
  const found = database.fixture.tenants[index];
  if (!found) {
    throw new Error('the fixture needs two tenants');
  }
  return found;
}

function authOf(user: SeededUser): VerifiedAuthContext {
  return { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
}

async function callerOf(user: SeededUser): Promise<WriteCaller> {
  const auth = authOf(user);
  return {
    db: database.app,
    catalogue,
    resolver: database.resolver,
    auth,
    granted: new Set(),
    scope: await database.resolver.resolve(auth),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

let storage: InMemoryObjectStorage;
let verdict: ScanVerdict;
let scans: number;

function deps(): FilesDeps {
  const scanHook: ScanHook = {
    scan: () => {
      scans += 1;
      return Promise.resolve(verdict);
    },
  };
  return {
    storage,
    presigner: storage,
    scanHook,
    policy: {
      allowedContentTypes: ['image/png', 'image/jpeg', 'application/pdf', 'text/plain'],
      maxSizeBytes: 10 * MIB,
      urlExpirySeconds: 600,
    },
  };
}

const body = { name: 'invoice.pdf', contentType: PDF, size: 12 };

/** What the client does in step 2: sends the bytes to the pre-signed URL. */
async function sendBytes(
  user: SeededUser,
  uploadId: string,
  bytes: Uint8Array,
  contentType = PDF,
): Promise<void> {
  const row = await rowOf(user, uploadId);
  await storage.put(parseObjectKey(row.storageKey, user.tenantId), bytes, { contentType });
}

async function rowOf(user: SeededUser, id: string) {
  const [row] = await asUser(database, user, (tx) =>
    tx.select().from(attachment).where(eq(attachment.id, id)),
  );
  if (!row) {
    throw new Error('the attachment row is missing');
  }
  return row;
}

async function started(user: SeededUser, input: unknown = body): Promise<string> {
  const { data } = await requestUpload(await callerOf(user), deps(), input);
  return data.uploadId;
}

async function expectWrite(promise: Promise<unknown>, code: string, field?: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(WriteError);
  const failure = error as WriteError;
  expect(failure.code).toBe(code);
  if (field) {
    expect(failure.fields?.map((entry) => entry.field)).toEqual([field]);
  }
}

describe('file upload', () => {
  // The fixture exists only after `beforeAll`, so the users are read there.
  let owner: SeededUser;
  let colleague: SeededUser;
  let stranger: SeededUser;

  beforeEach(async () => {
    await database.reset();
    owner = tenantOf(0).users.corporate;
    const second = tenantOf(0).users.company[0];
    if (!second) {
      throw new Error('the fixture needs a second user');
    }
    colleague = second;
    stranger = tenantOf(1).users.corporate;
    storage = new InMemoryObjectStorage(() => issuedAt);
    verdict = { verdict: 'clean' };
    scans = 0;
  });

  async function rowCount(): Promise<number> {
    return (await asUser(database, owner, (tx) => tx.select().from(attachment))).length;
  }

  describe('step 1: POST /files/uploads', () => {
    it('returns a PUT that expires after 10 minutes and stores a pending attachment', async () => {
      const { data } = await requestUpload(await callerOf(owner), deps(), body);
      expect(data.method).toBe('PUT');
      expect(data.expiresAt).toBe('2026-11-22T10:10:00.000Z');
      expect(data.headers['content-type']).toBe(PDF);
      expect(data.headers['content-length']).toBe('12');
      const row = await rowOf(owner, data.uploadId);
      expect(row).toMatchObject({
        name: 'invoice.pdf',
        contentType: PDF,
        sizeBytes: 12,
        status: 'pending',
        createdBy: owner.id,
        recordId: null,
      });
      expect(row.storageKey.startsWith(`${owner.tenantId}/`)).toBe(true);
    });

    it.each([
      ['over the 10 MB limit by one byte', { ...body, size: 10 * MIB + 1 }, 'size'],
      ['11 MB', { ...body, size: 11 * MIB }, 'size'],
      ['a type that is not allowed', { ...body, contentType: 'image/gif' }, 'contentType'],
      ['an executable', { ...body, contentType: 'application/x-msdownload' }, 'contentType'],
      ['an empty file', { ...body, size: 0 }, 'size'],
    ])('refuses %s with WRITE-001 and stores nothing', async (_name, input, field) => {
      await expectWrite(requestUpload(await callerOf(owner), deps(), input), 'WRITE-001', field);
      expect(await rowCount()).toBe(0);
    });

    it.each([10 * MIB, 1])('accepts a file of %i bytes', async (size) => {
      await expect(started(owner, { ...body, size })).resolves.toEqual(expect.any(String));
    });

    it.each(['image/png', 'image/jpeg', 'application/pdf', 'text/plain'])(
      'allows %s',
      async (type) => {
        await expect(started(owner, { ...body, contentType: type })).resolves.toEqual(
          expect.any(String),
        );
      },
    );
  });

  describe('step 3: POST /files/uploads/:uploadId/complete', () => {
    it('confirms the object, scans it and returns the attachment', async () => {
      const uploadId = await started(owner);
      await sendBytes(owner, uploadId, new Uint8Array(12));
      const { data } = await completeUpload(await callerOf(owner), deps(), uploadId);
      expect(data).toEqual({
        attachmentId: uploadId,
        name: 'invoice.pdf',
        size: 12,
        contentType: PDF,
      });
      expect((await rowOf(owner, uploadId)).status).toBe('available');
      expect(scans).toBe(1);
    });

    it('returns the same attachment when completed again, without scanning again', async () => {
      const uploadId = await started(owner);
      await sendBytes(owner, uploadId, new Uint8Array(12));
      const first = await completeUpload(await callerOf(owner), deps(), uploadId);
      const second = await completeUpload(await callerOf(owner), deps(), uploadId);
      expect(second).toEqual(first);
      expect(scans).toBe(1);
    });

    it('lets only the user who started the upload complete it', async () => {
      const uploadId = await started(owner);
      await sendBytes(owner, uploadId, new Uint8Array(12));
      await expectWrite(completeUpload(await callerOf(colleague), deps(), uploadId), 'WRITE-002');
      expect((await rowOf(owner, uploadId)).status).toBe('pending');
      expect(scans).toBe(0);
    });

    it('fails when the object was never uploaded, and the upload stays pending', async () => {
      const uploadId = await started(owner);
      await expectWrite(
        completeUpload(await callerOf(owner), deps(), uploadId),
        'WRITE-001',
        'upload',
      );
      expect((await rowOf(owner, uploadId)).status).toBe('pending');
      await sendBytes(owner, uploadId, new Uint8Array(12));
      await expect(completeUpload(await callerOf(owner), deps(), uploadId)).resolves.toBeTruthy();
    });

    it('rejects an object whose size differs from the declared size, and deletes it', async () => {
      const uploadId = await started(owner);
      await sendBytes(owner, uploadId, new Uint8Array(13));
      await expectWrite(
        completeUpload(await callerOf(owner), deps(), uploadId),
        'WRITE-001',
        'upload',
      );
      const row = await rowOf(owner, uploadId);
      expect(row.status).toBe('rejected');
      expect(await storage.head(parseObjectKey(row.storageKey, owner.tenantId))).toBeNull();
      await expectWrite(
        completeUpload(await callerOf(owner), deps(), uploadId),
        'WRITE-001',
        'upload',
      );
    });

    it('rejects an object whose type differs from the declared type', async () => {
      const uploadId = await started(owner);
      await sendBytes(owner, uploadId, new Uint8Array(12), 'text/html');
      await expectWrite(
        completeUpload(await callerOf(owner), deps(), uploadId),
        'WRITE-001',
        'upload',
      );
      expect((await rowOf(owner, uploadId)).status).toBe('rejected');
      expect(scans).toBe(0);
    });

    it('rejects an infected file and records why', async () => {
      verdict = { verdict: 'infected', reason: 'EICAR' };
      const uploadId = await started(owner);
      await sendBytes(owner, uploadId, new Uint8Array(12));
      await expectWrite(
        completeUpload(await callerOf(owner), deps(), uploadId),
        'WRITE-001',
        'upload',
      );
      expect(await rowOf(owner, uploadId)).toMatchObject({
        status: 'rejected',
        rejectionReason: 'EICAR',
      });
    });

    it('keeps the upload pending when the scanner cannot decide, so the call can be repeated', async () => {
      verdict = { verdict: 'error', reason: 'scanner down' };
      const uploadId = await started(owner);
      await sendBytes(owner, uploadId, new Uint8Array(12));
      await expect(completeUpload(await callerOf(owner), deps(), uploadId)).rejects.toBeInstanceOf(
        FileScanUnavailableError,
      );
      expect((await rowOf(owner, uploadId)).status).toBe('pending');
      verdict = { verdict: 'clean' };
      await expect(completeUpload(await callerOf(owner), deps(), uploadId)).resolves.toBeTruthy();
    });

    it('answers WRITE-002 for an id that is not an upload', async () => {
      await expectWrite(completeUpload(await callerOf(owner), deps(), uuidv7()), 'WRITE-002');
      await expectWrite(completeUpload(await callerOf(owner), deps(), 'not-a-uuid'), 'WRITE-002');
    });
  });

  describe('tenants', () => {
    it("lets another tenant neither see nor complete a user's upload", async () => {
      const uploadId = await started(owner);
      await sendBytes(owner, uploadId, new Uint8Array(12));
      await expectWrite(completeUpload(await callerOf(stranger), deps(), uploadId), 'WRITE-002');
      expect(await readUnattached(await callerOf(stranger), uploadId)).toBeNull();
      expect((await rowOf(owner, uploadId)).status).toBe('pending');
      const visible = await asUser(database, stranger, (tx) => tx.select().from(attachment));
      expect(visible).toEqual([]);
    });
  });

  describe('visibility', () => {
    async function available(user: SeededUser): Promise<string> {
      const uploadId = await started(user);
      await sendBytes(user, uploadId, new Uint8Array(12));
      await completeUpload(await callerOf(user), deps(), uploadId);
      return uploadId;
    }

    const ticket = { module: 'support', entity: 'ticket' };

    async function attach(user: SeededUser, ids: string[], recordId = uuidv7()) {
      const caller = await callerOf(user);
      return withAuditedTransaction(
        database.app,
        caller.auth,
        database.resolver,
        caller.actor,
        (tx) =>
          attachToRecord(tx, {
            auth: caller.auth,
            attachmentIds: ids,
            record: { ...ticket, id: recordId },
          }),
      );
    }

    it('hides an unattached attachment from a second user in the same tenant', async () => {
      const id = await available(owner);
      expect(await readUnattached(await callerOf(owner), id)).toMatchObject({ attachmentId: id });
      expect(await readUnattached(await callerOf(colleague), id)).toBeNull();
    });

    it('attaches the uploader’s own attachments to a record and lists them', async () => {
      const first = await available(owner);
      const second = await available(owner);
      const recordId = uuidv7();
      const attached = await attach(owner, [second, first], recordId);
      expect(attached.map((entry) => entry.attachmentId)).toEqual([second, first]);
      const listed = await asUser(database, owner, (tx) =>
        listRecordAttachments(tx, { ...ticket, id: recordId }),
      );
      expect(listed.map((entry) => entry.attachmentId).sort()).toEqual([first, second].sort());
      expect((await rowOf(owner, first)).version).toBe(3);
      // After a record refers to it, it is no longer the uploader's private attachment.
      expect(await readUnattached(await callerOf(owner), first)).toBeNull();
    });

    it('refuses an attachment another user uploaded', async () => {
      const id = await available(owner);
      await expectWrite(attach(colleague, [id]), 'WRITE-001', 'attachments');
      expect((await rowOf(owner, id)).recordId).toBeNull();
    });

    it('refuses an attachment another tenant uploaded', async () => {
      const id = await available(owner);
      await expectWrite(attach(stranger, [id]), 'WRITE-001', 'attachments');
    });

    it('refuses an attachment that is already attached', async () => {
      const id = await available(owner);
      await attach(owner, [id]);
      await expectWrite(attach(owner, [id]), 'WRITE-001', 'attachments');
    });

    it('attaches nothing when one of the ids is not attachable', async () => {
      const good = await available(owner);
      const pending = await started(owner);
      await expectWrite(attach(owner, [good, pending]), 'WRITE-001', 'attachments');
      expect((await rowOf(owner, good)).recordId).toBeNull();
    });

    it('refuses a repeated id, an unknown id and a malformed id', async () => {
      const id = await available(owner);
      await expectWrite(attach(owner, [id, id]), 'WRITE-001', 'attachments');
      await expectWrite(attach(owner, [uuidv7()]), 'WRITE-001', 'attachments');
      await expectWrite(attach(owner, ['nope']), 'WRITE-001', 'attachments');
    });

    it('opens an attached file for its record only', async () => {
      const id = await available(owner);
      const recordId = uuidv7();
      await attach(owner, [id], recordId);
      const opened = await asUser(database, owner, (tx) =>
        openRecordAttachment(tx, { ...ticket, id: recordId }, id),
      );
      expect(opened).toMatchObject({ name: 'invoice.pdf', size: 12, contentType: PDF });
      expect(opened?.key.startsWith(owner.tenantId + '/')).toBe(true);
      const other = await asUser(database, owner, (tx) =>
        openRecordAttachment(tx, { ...ticket, id: uuidv7() }, id),
      );
      expect(other).toBeNull();
      const unknown = await asUser(database, owner, (tx) =>
        openRecordAttachment(tx, { ...ticket, id: recordId }, uuidv7()),
      );
      expect(unknown).toBeNull();
      const malformed = await asUser(database, owner, (tx) =>
        openRecordAttachment(tx, { ...ticket, id: recordId }, 'nope'),
      );
      expect(malformed).toBeNull();
    });

    it('does not open an unattached file, or one from another tenant', async () => {
      const loose = await available(owner);
      const recordId = uuidv7();
      expect(
        await asUser(database, owner, (tx) =>
          openRecordAttachment(tx, { ...ticket, id: recordId }, loose),
        ),
      ).toBeNull();
      await attach(owner, [loose], recordId);
      expect(
        await asUser(database, stranger, (tx) =>
          openRecordAttachment(tx, { ...ticket, id: recordId }, loose),
        ),
      ).toBeNull();
    });

    it('lets only one of two concurrent attaches win', async () => {
      const id = await available(owner);
      const results = await Promise.allSettled([attach(owner, [id]), attach(owner, [id])]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    });
  });
});
