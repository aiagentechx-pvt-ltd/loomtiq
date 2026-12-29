import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, countingDatabase, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { insertAttachment } from '../../infra/repository';
import { listAttachmentsOfRecords, listRecordAttachments } from '../../src';

const database = useTestDatabase();
const defectLine = { module: 'quality', entity: 'defect_record' };

interface StoredPhoto {
  readonly recordId: string;
  readonly name: string;
  readonly createdAt?: Date;
  readonly entity?: string;
}

async function storePhoto(
  user: SeededUser,
  { recordId, name, createdAt = new Date(), entity = defectLine.entity }: StoredPhoto,
): Promise<string> {
  const id = uuidv7();
  await asUser(database, user, (tx) =>
    insertAttachment(tx, {
      id,
      tenantId: user.tenantId,
      createdBy: user.id,
      updatedBy: user.id,
      createdAt,
      updatedAt: createdAt,
      name,
      contentType: 'image/jpeg',
      sizeBytes: 12,
      storageKey: `${user.tenantId}/attachments/${id}/${name}`,
      status: 'available',
      recordModule: defectLine.module,
      recordEntity: entity,
      recordId,
    }),
  );
  return id;
}

describe('the attachments of many records', () => {
  let owner: SeededUser;
  let stranger: SeededUser;

  beforeEach(async () => {
    await database.reset();
    const [first, second] = database.fixture.tenants;
    if (!first || !second) {
      throw new Error('the fixture needs two tenants');
    }
    owner = first.users.corporate;
    stranger = second.users.corporate;
  });

  function readAsOwner<Read>(read: (tx: AppDatabase) => Promise<Read>): Promise<Read> {
    return asUser(database, owner, read);
  }

  it('#2048 TC1 TC4 are listed by record in the order they were created, as one by one', async () => {
    const recordIds = [uuidv7(), uuidv7(), uuidv7()] as const;
    const [withTwo, withNone, withOne] = recordIds;
    await storePhoto(owner, {
      recordId: withTwo,
      name: 'second.jpg',
      createdAt: new Date('2026-12-26T09:01:00Z'),
    });
    await storePhoto(owner, {
      recordId: withTwo,
      name: 'first.jpg',
      createdAt: new Date('2026-12-26T09:00:00Z'),
    });
    await storePhoto(owner, { recordId: withOne, name: 'only.jpg' });

    const byRecord = await readAsOwner((tx) => listAttachmentsOfRecords(tx, defectLine, recordIds));

    const namesOf = (recordId: string) => byRecord.get(recordId)?.map((photo) => photo.name);
    expect(namesOf(withTwo)).toEqual(['first.jpg', 'second.jpg']);
    expect(namesOf(withNone)).toEqual([]);
    expect(namesOf(withOne)).toEqual(['only.jpg']);
    for (const id of recordIds) {
      const oneByOne = await readAsOwner((tx) => listRecordAttachments(tx, { ...defectLine, id }));
      expect(byRecord.get(id)).toEqual(oneByOne);
    }
  });

  it('#2048 TC2 TC5 take one statement for 100 records and none for no record', async () => {
    const counting = countingDatabase(database.appUrl, 1);
    const statementsFor = async (recordIds: readonly string[]) => {
      const auth = { tenantId: owner.tenantId, userId: owner.id, assignment: owner.assignment };
      return withScopedTransaction(counting.db, auth, database.resolver, async (tx) => {
        const before = counting.statements();
        const byRecord = await listAttachmentsOfRecords(tx, defectLine, recordIds);
        expect(byRecord.size).toBe(recordIds.length);
        return counting.statements() - before;
      });
    };
    try {
      expect(await statementsFor(Array.from({ length: 100 }, () => uuidv7()))).toBe(1);
      expect(await statementsFor([])).toBe(0);
    } finally {
      await counting.end();
    }
  });

  it('#2048 TC3 leave out those of another tenant and of another entity with the same id', async () => {
    const recordId = uuidv7();
    await storePhoto(stranger, { recordId, name: 'other-tenant.jpg' });
    await storePhoto(owner, { recordId, name: 'other-entity.jpg', entity: 'inspection' });

    const byRecord = await readAsOwner((tx) =>
      listAttachmentsOfRecords(tx, defectLine, [recordId]),
    );

    expect(byRecord).toEqual(new Map([[recordId, []]]));
  });
});
