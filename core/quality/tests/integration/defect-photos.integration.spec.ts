import { recordDefectSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { listRecordAttachments } from '@loomtiq/files';
import { asUser, countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import {
  capturePorts,
  clerk,
  defectBody,
  openUnit,
  recordDefect,
  voidBody,
  voidLine,
} from './capture-fixtures';
import { photoStorage, uploadPhoto } from './photo-fixtures';
import { database, home } from './request-fixtures';
import { readRun, resetForSampling } from './start-sample-fixtures';

const refusedAttachments = { code: 'WRITE-001', fields: [{ field: 'attachments' }] };

describe('the photos of a defect', () => {
  let counting: CountingDatabase;
  let opened: Awaited<ReturnType<typeof openUnit>>;

  beforeAll(() => {
    counting = countingDatabase(database.appUrl, 2);
  });

  afterAll(async () => {
    await counting.end();
  });

  beforeEach(async () => {
    await resetForSampling();
    opened = await openUnit();
  });

  const run = (db = database.app) => readRun(opened.requestId, capturePorts, db);

  async function defectsOfRun() {
    return (await run()).units.flatMap((unit) => unit.defects);
  }

  /** Records a defect on the open unit; returns the id of its line. */
  async function recordWith(photoFileIds?: string[]): Promise<string> {
    const { data: recorded } = await recordDefect(
      defectBody(opened.unitId, photoFileIds === undefined ? {} : { photoFileIds }),
    );
    if (recorded.lineId === null) {
      throw new Error('recording a defect returned no line');
    }
    return recorded.lineId;
  }

  const attachedTo = (lineId: string) =>
    asUser(database, clerk(), (tx) =>
      listRecordAttachments(tx, { module: 'quality', entity: 'defect_record', id: lineId }),
    );

  it('#2064 TC1 are attached to its line and listed by the run in the order added', async () => {
    const photoIds = [await uploadPhoto(), await uploadPhoto()];
    const lineId = await recordWith(photoIds);
    expect((await attachedTo(lineId)).map((photo) => photo.attachmentId)).toEqual(photoIds);
    expect(await defectsOfRun()).toMatchObject([{ lineId, photoFileIds: photoIds }]);
  });

  it('#2064 TC2 are refused when not available, not the caller’s or held by another record', async () => {
    const [colleague] = home().users.branch;
    const held = await uploadPhoto();
    const heldBy = await recordWith([held]);
    const refusedIds = [
      await uploadPhoto({ finish: false }),
      await uploadPhoto({ user: colleague ?? clerk() }),
      held,
      uuidv7(),
    ];
    for (const photoId of refusedIds) {
      await expect(recordWith([await uploadPhoto(), photoId])).rejects.toMatchObject(
        refusedAttachments,
      );
    }
    expect((await defectsOfRun()).map((defect) => defect.lineId)).toEqual([heldBy]);
  });

  it('#2064 TC3 are refused by the contract when repeated or more than five', () => {
    const photoId = uuidv7();
    const repeated = defectBody(opened.unitId, { photoFileIds: [photoId, photoId] });
    const six = defectBody(opened.unitId, { photoFileIds: Array.from({ length: 6 }, uuidv7) });
    expect(recordDefectSchema.safeParse(repeated).success).toBe(false);
    expect(recordDefectSchema.safeParse(six).success).toBe(false);
  });

  it('#2064 TC4 are attached once when the command is sent twice', async () => {
    const photoId = await uploadPhoto();
    const body = defectBody(opened.unitId, { photoFileIds: [photoId] });
    const { data: first } = await recordDefect(body);
    const { data: second } = await recordDefect(body);
    expect(second).toEqual(first);
    expect(await defectsOfRun()).toMatchObject([{ photoFileIds: [photoId] }]);
  });

  it('#2064 TC5 stay attached and stored when the line is voided', async () => {
    const photoId = await uploadPhoto();
    const lineId = await recordWith([photoId]);
    const { keys: storedKeys } = await photoStorage.list('');
    await voidLine(voidBody(opened.unitId, lineId, { lineKind: 'defect' }));
    expect(await attachedTo(lineId)).toMatchObject([{ attachmentId: photoId }]);
    expect((await photoStorage.list('')).keys).toEqual(storedKeys);
    expect(await defectsOfRun()).toEqual([]);
  });

  it('#2064 TC6 are read with one statement for 30 defects', async () => {
    async function statementsOfRun() {
      counting.reset();
      await run(counting.db);
      return counting.statements();
    }
    const withoutDefects = await statementsOfRun();
    for (let place = 0; place < 30; place += 1) {
      await recordWith([await uploadPhoto()]);
    }
    expect(await statementsOfRun()).toBe(withoutDefects + 1);
  });

  it('#2064 TC7 are none for a defect recorded without them', async () => {
    const lineId = await recordWith();
    expect(await attachedTo(lineId)).toEqual([]);
    expect(await defectsOfRun()).toMatchObject([{ lineId, photoFileIds: [] }]);
  });

  it('#2064 TC8 are refused when the file is of another tenant', async () => {
    const neighbour = database.fixture.tenants[1];
    if (!neighbour) {
      throw new Error('the fixture needs two tenants');
    }
    const foreign = await uploadPhoto({ user: neighbour.users.corporate });
    await expect(recordWith([foreign])).rejects.toMatchObject(refusedAttachments);
    expect(await defectsOfRun()).toEqual([]);
  });
});
