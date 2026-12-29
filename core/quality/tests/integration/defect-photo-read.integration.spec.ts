import { uuidv7 } from '@loomtiq/db';
import { InMemoryObjectStorage, type ObjectStorage } from '@loomtiq/files';
import { QualityController } from '../../api/quality.controller';
import {
  capturePorts,
  clerk,
  defectBody,
  openUnit,
  recordDefect,
  voidBody,
  voidLine,
} from './capture-fixtures';
import { PHOTO_BYTES, PHOTO_TYPE, photoStorage, uploadPhoto } from './photo-fixtures';
import { branchOf, catalogue, database, fakeStatusPort, home, ports } from './request-fixtures';
import { STARTER_GRANTED } from './start-inspection-fixtures';
import { readRun, resetForSampling } from './start-sample-fixtures';

const notFound = { code: 'WRITE-002' };

describe('a photo of a defect is opened', () => {
  let opened: Awaited<ReturnType<typeof openUnit>>;
  let photoId: string;
  let lineId: string;

  beforeEach(async () => {
    await resetForSampling();
    opened = await openUnit();
    photoId = await uploadPhoto();
    lineId = await recordWith(photoId);
  });

  async function recordWith(fileId: string): Promise<string> {
    const { data: recorded } = await recordDefect(
      defectBody(opened.unitId, { photoFileIds: [fileId] }),
    );
    return recorded.lineId ?? '';
  }

  /** What the route sends. The address is the clerk's own photo, unless told otherwise. */
  async function open(
    address: { inspectionUnitId?: string; lineId?: string; fileId?: string } = {},
    options: { branchIndex?: 0 | 1; storage?: ObjectStorage | null } = {},
  ) {
    const { branchIndex = 0, storage = photoStorage } = options;
    const headers = new Map<string, string | number>();
    const sent: { status: number; body: Uint8Array; headers: typeof headers } = {
      status: 0,
      body: new Uint8Array(),
      headers,
    };
    const response = {
      status: (code: number) => {
        sent.status = code;
        return response;
      },
      setHeader: (name: string, value: string | number) => {
        headers.set(name, value);
        return response;
      },
      end: (body: Uint8Array) => {
        sent.body = body;
      },
    };
    const { id: userId, tenantId, assignment, email } = clerk();
    const controller = new QualityController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: {
        ...ports,
        ...fakeStatusPort(),
        ...capturePorts,
        companyOfBranch: () => Promise.resolve(branchOf(home(), branchIndex).companyId),
      },
      ...(storage ? { storage } : {}),
    });
    const request = {
      accessPrincipal: {
        loginId: email,
        permissions: STARTER_GRANTED,
        auth: { tenantId, userId, assignment },
        activeBranchId: branchOf(home(), branchIndex).id,
      },
    };
    const target = { inspectionUnitId: opened.unitId, lineId, fileId: photoId, ...address };
    await controller.defectPhoto(request, target, response);
    return sent;
  }

  it('#2065 TC1 TC9 with its bytes, type and name, and headers that keep it out of a cache', async () => {
    const { status, body, headers } = await open();
    expect(status).toBe(200);
    expect(body).toEqual(PHOTO_BYTES);
    expect(Object.fromEntries(headers)).toMatchObject({
      'content-type': PHOTO_TYPE,
      'content-disposition': `inline; filename="flaw.png"; filename*=UTF-8''flaw.png`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    });
  });

  it('#2065 TC2 is not found from another branch', async () => {
    await expect(open({}, { branchIndex: 1 })).rejects.toMatchObject(notFound);
  });

  it('#2065 TC3 is not found when the line does not hold the file', async () => {
    const ofOtherLine = await uploadPhoto();
    await recordWith(ofOtherLine);
    const heldByNone = await uploadPhoto();
    for (const fileId of [ofOtherLine, heldByNone, uuidv7(), 'not-a-uuid']) {
      await expect(open({ fileId })).rejects.toMatchObject(notFound);
    }
  });

  it('#2065 TC3 is not found when the address is not made of ids', async () => {
    await expect(open({ lineId: 'not-a-uuid' })).rejects.toMatchObject(notFound);
    await expect(open({ inspectionUnitId: 'not-a-uuid' })).rejects.toMatchObject(notFound);
  });

  it('#2065 TC4 is not found when its bytes are gone', async () => {
    const storage = new InMemoryObjectStorage();
    await expect(open({}, { storage })).rejects.toMatchObject(notFound);
  });

  it('#2065 TC6 fails naming the storage option when the host did not pass it', async () => {
    await expect(open({}, { storage: null })).rejects.toThrow(/storage/);
  });

  it('#2065 TC7 is not found under another unit', async () => {
    const { units } = await readRun(opened.requestId, capturePorts);
    const other = units.find((unit) => unit.inspectionUnitId !== opened.unitId);
    await expect(open({ inspectionUnitId: other?.inspectionUnitId ?? '' })).rejects.toMatchObject(
      notFound,
    );
  });

  it('#2065 TC8 also when the line is voided', async () => {
    await voidLine(voidBody(opened.unitId, lineId, { lineKind: 'defect' }));
    expect((await open()).body).toEqual(PHOTO_BYTES);
  });
});
