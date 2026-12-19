import { eq } from 'drizzle-orm';
import { gateCheckKeys } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import {
  completeUpload,
  InMemoryObjectStorage,
  listRecordAttachments,
  parseObjectKey,
  requestUpload,
  type FilesDeps,
} from '@loomtiq/files';
import { asUser, auditEntryProbe, expectPostgres } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { readGateVisit, readOnSiteVisits } from '../../application/read-gate-visit';
import { recordGateInCommand } from '../../index';
import { gateVisit, gateVisitCheck, gateVisitPhoto } from '../../infra/schema';
import {
  auditedValues,
  callerWith,
  database,
  ExpectedReceipts,
  home,
  optionsFor,
  readAs,
} from './gate-fixture';

const receipts = new ExpectedReceipts();
const storage = new InMemoryObjectStorage();
const PHOTO = 'image/png';
const PHOTO_SIZE = 4;
const OBJECT_URL_PREFIX = 'memory://objects/';

const answers = [
  { key: 'seal_intact', passed: true },
  { key: 'vehicle_clean', passed: false },
];

function filesDeps(): FilesDeps {
  return {
    storage,
    presigner: storage,
    scanHook: { scan: () => Promise.resolve({ verdict: 'clean' }) },
    policy: { allowedContentTypes: [PHOTO], maxSizeBytes: 1024, urlExpirySeconds: 600 },
  };
}

/** The guard's three steps: ask for a URL, send the bytes, complete. Gives the attachment id. */
async function uploadPhoto(): Promise<string> {
  const user = home().user;
  const caller = await callerWith(user);
  const ticket = await requestUpload(caller, filesDeps(), {
    name: 'seal.png',
    contentType: PHOTO,
    size: PHOTO_SIZE,
  });
  const key = ticket.data.url.slice(OBJECT_URL_PREFIX.length).split('?')[0] ?? '';
  await storage.put(parseObjectKey(key, user.tenantId), new Uint8Array(PHOTO_SIZE), {
    contentType: PHOTO,
  });
  await completeUpload(caller, filesDeps(), ticket.data.uploadId);
  return ticket.data.uploadId;
}

function gateInBody(details?: object) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-07',
    vehicleRef: 'TRK-4471',
    driverName: 'Ravi',
    expectedReceiptIds: [receipts.add('submitted')],
    ...(details ? { details } : {}),
  };
}

async function recordGateIn(body: unknown) {
  return executeCommand(
    await callerWith(home().user),
    recordGateInCommand(optionsFor(receipts)),
    body,
  );
}

function readerOf() {
  const { user } = home();
  return {
    db: database.app,
    auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    resolver: database.resolver,
    ports: optionsFor(receipts).ports,
  };
}

const storedChecks = () => readAs(home().user, (tx) => tx.select().from(gateVisitCheck));
const storedPhotos = () => readAs(home().user, (tx) => tx.select().from(gateVisitPhoto));

describe('gate-in checks and photos', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#724 TC1 reads back two checks with the same keys and answers, in the order sent', async () => {
    const saved = await recordGateIn(gateInBody({ checks: answers }));

    const visit = await readGateVisit(readerOf(), saved.data.gateVisitId);
    const page = await readOnSiteVisits(readerOf(), {});

    expect(visit.details?.checks).toEqual(answers);
    expect(page.rows[0]?.details?.checks).toEqual(answers);
    expect(await storedChecks()).toHaveLength(answers.length);
  });

  it('#724 TC2 reads back three photo ids in the order sent and attaches them to the visit', async () => {
    const photoFileIds = [await uploadPhoto(), await uploadPhoto(), await uploadPhoto()];

    const saved = await recordGateIn(gateInBody({ photoFileIds }));

    const visit = await readGateVisit(readerOf(), saved.data.gateVisitId);
    expect(visit.details?.photoFileIds).toEqual(photoFileIds);
    const attached = await readAs(home().user, (tx) =>
      listRecordAttachments(tx, {
        module: 'gate',
        entity: 'gate_visit',
        id: saved.data.gateVisitId,
      }),
    );
    expect(attached.map((file) => file.attachmentId).sort()).toEqual([...photoFileIds].sort());
  });

  it('#724 TC2 refuses a photo id that was never uploaded and stores nothing', async () => {
    await expect(
      recordGateIn(gateInBody({ checks: answers, photoFileIds: [uuidv7()] })),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'attachments' }] });

    expect(await readAs(home().user, (tx) => tx.select().from(gateVisit))).toEqual([]);
    expect(await storedChecks()).toEqual([]);
    expect(await storedPhotos()).toEqual([]);
    const audit = await readAs(home().user, (tx) =>
      tx.select().from(auditEntryProbe).where(eq(auditEntryProbe.entity, 'gate_visit')),
    );
    expect(audit).toEqual([]);
  });

  it('#724 TC3 reads empty lists for the old payload', async () => {
    const saved = await recordGateIn(gateInBody());

    const visit = await readGateVisit(readerOf(), saved.data.gateVisitId);

    expect(visit.details).toMatchObject({ checks: [], photoFileIds: [] });
    expect(await storedChecks()).toEqual([]);
    expect(await storedPhotos()).toEqual([]);
  });

  it('#724 TC1 refuses a check key the contract does not list', async () => {
    await recordGateIn(gateInBody({ checks: answers }));
    const [stored] = await storedChecks();
    if (!stored) {
      throw new Error('the gate-in stored no check');
    }

    await expectPostgres('23514', () =>
      asUser(database, home().user, (tx) =>
        tx
          .update(gateVisitCheck)
          .set({ checkKey: `not_${gateCheckKeys[0]}` })
          .where(eq(gateVisitCheck.id, stored.id)),
      ),
    );
  });

  it('#724 TC5 stores no second set of rows when the same command is sent again', async () => {
    const photoFileIds = [await uploadPhoto(), await uploadPhoto()];
    const body = gateInBody({ checks: answers, photoFileIds });

    const first = await recordGateIn(body);
    const retry = await recordGateIn(body);

    expect(retry.data).toEqual(first.data);
    expect(await storedChecks()).toHaveLength(answers.length);
    expect(await storedPhotos()).toHaveLength(photoFileIds.length);
  });

  it('#724 TC6 audits the checks and the photo ids', async () => {
    const photoFileIds = [await uploadPhoto(), await uploadPhoto()];

    const saved = await recordGateIn(gateInBody({ checks: answers, photoFileIds }));

    const audit = await auditedValues(home().user, saved.data.gateVisitId);
    expect(audit.get('checks')).toEqual(['seal_intact: passed', 'vehicle_clean: failed']);
    expect(audit.get('photo_file_ids')).toEqual(photoFileIds);
  });

  it('#724 TC6 audits no checks or photos when none were sent', async () => {
    const saved = await recordGateIn(gateInBody());

    const audit = await auditedValues(home().user, saved.data.gateVisitId);
    expect(audit.has('checks')).toBe(false);
    expect(audit.has('photo_file_ids')).toBe(false);
  });
});
