import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { createDatabase, type IamDatabase } from './db.js';
import { ensureDatabase } from './ensure-database.sql-escape.js';
import { migrateIam } from './migrate.js';
import {
  createNotice,
  currentNotices,
  listNotices,
  NOTICE_TEXT_LIMIT,
  NoticeError,
  readNotice,
  saveNotice,
  type Notice,
  type NoticeFields,
} from './notice.js';
import { notice, organization } from './schema.js';
import { externalAdminUrl, testDatabaseName } from './test-database.js';

const NOW = new Date('2026-11-22T10:00:00.000Z');
const minutes = (offset: number) => new Date(NOW.getTime() + offset * 60_000);

describe('sign-in notice storage (integration)', () => {
  let db: IamDatabase;
  let pool: Pool;
  let stop: () => Promise<void> = async () => undefined;
  let orgA: string;
  let orgB: string;

  async function makeOrganization(): Promise<string> {
    const id = randomUUID();
    await db
      .insert(organization)
      .values({ id, name: `Notice ${id}`, slug: `notice-${id}`, createdAt: new Date() });
    return id;
  }

  beforeAll(async () => {
    const adminUrl = externalAdminUrl(process.env);
    let url: string;
    if (adminUrl) {
      url = await ensureDatabase(adminUrl, testDatabaseName(process.env));
    } else {
      const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
      const container = await new PostgreSqlContainer('postgres:18')
        .withDatabase(testDatabaseName(process.env))
        .withUsername('iam')
        .withPassword('iam')
        .start();
      url = container.getConnectionUri();
      stop = async () => {
        await container.stop();
      };
    }
    ({ db, pool } = createDatabase(url));
    await migrateIam(db);
  });

  beforeEach(async () => {
    orgA = await makeOrganization();
    orgB = await makeOrganization();
  });

  afterEach(async () => {
    // Only the organisations this test created. The cascade removes their notices.
    for (const id of [orgA, orgB]) {
      await db.delete(organization).where(eq(organization.id, id));
    }
  });

  afterAll(async () => {
    await pool.end();
    await stop();
  });

  const fields = (patch: Partial<NoticeFields> = {}): NoticeFields => ({
    application: null,
    text: 'Maintenance tonight',
    validFrom: minutes(-60),
    validTo: null,
    ...patch,
  });

  const make = (organizationId: string, patch: Partial<NoticeFields> = {}): Promise<Notice> =>
    createNotice(db, { organizationId, createdBy: 'EMP-1', ...fields(patch) });

  const texts = async (state: Parameters<typeof listNotices>[2], organizationId = orgA) =>
    (await listNotices(db, organizationId, state, NOW)).map((row) => row.text).sort();

  it('creates a notice at version 1 and stores the text as given', async () => {
    const markup = '  <b>Hello</b> & <script>alert(1)</script>  ';
    const created = await make(orgA, { text: markup });
    expect(created).toMatchObject({
      organizationId: orgA,
      text: markup,
      version: 1,
      createdBy: 'EMP-1',
      updatedBy: 'EMP-1',
      application: null,
      validTo: null,
    });
    expect((await readNotice(db, orgA, created.id))?.text).toBe(markup);
  });

  it('sorts notices into current, scheduled and past, with validTo exclusive', async () => {
    await make(orgA, { text: 'started exactly now', validFrom: NOW });
    await make(orgA, { text: 'open ended', validFrom: minutes(-10) });
    await make(orgA, { text: 'ends in a minute', validFrom: minutes(-10), validTo: minutes(1) });
    await make(orgA, { text: 'ends exactly now', validFrom: minutes(-10), validTo: NOW });
    await make(orgA, {
      text: 'ended a minute ago',
      validFrom: minutes(-10),
      validTo: minutes(-1),
    });
    await make(orgA, { text: 'starts in a minute', validFrom: minutes(1) });
    await make(orgA, {
      text: 'starts later, ends later',
      validFrom: minutes(5),
      validTo: minutes(9),
    });

    expect(await texts('current')).toEqual(
      ['ends in a minute', 'open ended', 'started exactly now'].sort(),
    );
    expect(await texts('scheduled')).toEqual(
      ['starts in a minute', 'starts later, ends later'].sort(),
    );
    expect(await texts('past')).toEqual(['ended a minute ago', 'ends exactly now'].sort());
    expect(await texts('all')).toHaveLength(7);
  });

  it('shows a notice that starts one instant ahead as scheduled, not current', async () => {
    await make(orgA, { text: 'soon', validFrom: new Date(NOW.getTime() + 1) });
    expect(await texts('current')).toEqual([]);
    expect(await texts('scheduled')).toEqual(['soon']);
  });

  it('lists the newest start first', async () => {
    await make(orgA, { text: 'older', validFrom: minutes(-30) });
    await make(orgA, { text: 'newer', validFrom: minutes(-10) });
    const rows = await listNotices(db, orgA, 'all', NOW);
    expect(rows.map((row) => row.text)).toEqual(['newer', 'older']);
  });

  it('returns the current notices for an application and for every application', async () => {
    await make(orgA, { text: 'everyone' });
    await make(orgA, { text: 'web only', application: 'web' });
    await make(orgA, { text: 'mobile only', application: 'mobile' });
    await make(orgA, { text: 'web, later', application: 'web', validFrom: minutes(5) });
    await make(orgA, {
      text: 'web, over',
      application: 'web',
      validFrom: minutes(-20),
      validTo: minutes(-10),
    });
    await make(orgB, { text: 'other customer' });

    const web = await currentNotices(db, orgA, 'web', NOW);
    expect(web.map((row) => row.text).sort()).toEqual(['everyone', 'web only']);
    const mobile = await currentNotices(db, orgA, 'mobile', NOW);
    expect(mobile.map((row) => row.text).sort()).toEqual(['everyone', 'mobile only']);
  });

  it('edits a notice, bumps the version, and ends it by setting validTo', async () => {
    const created = await make(orgA);
    const edited = await saveNotice(db, {
      organizationId: orgA,
      id: created.id,
      ...fields({ text: 'Updated', application: 'web' }),
      expectedVersion: 1,
      updatedBy: 'EMP-2',
    });
    expect(edited).toMatchObject({
      text: 'Updated',
      application: 'web',
      version: 2,
      updatedBy: 'EMP-2',
    });

    const ended = await saveNotice(db, {
      organizationId: orgA,
      id: created.id,
      ...fields({ text: 'Updated', application: 'web', validTo: NOW }),
      expectedVersion: 2,
      updatedBy: 'EMP-2',
    });
    expect(ended).toMatchObject({ version: 3 });
    expect(await texts('current')).toEqual([]);
    expect(await texts('past')).toEqual(['Updated']);
  });

  it('answers a stale version as a conflict and writes nothing', async () => {
    const created = await make(orgA);
    await saveNotice(db, {
      organizationId: orgA,
      id: created.id,
      ...fields({ text: 'First' }),
      expectedVersion: 1,
      updatedBy: 'EMP-2',
    });
    const stale = await saveNotice(db, {
      organizationId: orgA,
      id: created.id,
      ...fields({ text: 'Second' }),
      expectedVersion: 1,
      updatedBy: 'EMP-3',
    });
    expect(stale).toBe('conflict');
    expect(await readNotice(db, orgA, created.id)).toMatchObject({ text: 'First', version: 2 });
  });

  it('refuses text, period and application that are not valid', async () => {
    const refuse = (patch: Partial<NoticeFields>, code: NoticeError['code']) =>
      expect(make(orgA, patch)).rejects.toMatchObject({ name: 'NoticeError', code });
    await refuse({ text: '' }, 'text-invalid');
    await refuse({ text: '   ' }, 'text-invalid');
    await refuse({ text: 'x'.repeat(NOTICE_TEXT_LIMIT + 1) }, 'text-invalid');
    await refuse({ validTo: minutes(-60) }, 'period-invalid');
    await refuse({ validTo: minutes(-61) }, 'period-invalid');
    await refuse({ application: 'kiosk' }, 'application-unknown');
    await expect(make(orgA, { text: 'x'.repeat(NOTICE_TEXT_LIMIT) })).resolves.toBeDefined();
    await expect(
      createNotice(db, { organizationId: randomUUID(), createdBy: 'EMP-1', ...fields() }),
    ).rejects.toMatchObject({ code: 'organisation-missing' });
  });

  it('never lets one organisation read or change another organisation notices', async () => {
    const own = await make(orgA, { text: 'A notice' });
    const theirs = await make(orgB, { text: 'B notice' });

    expect(await texts('all', orgA)).toEqual(['A notice']);
    expect(await texts('all', orgB)).toEqual(['B notice']);
    expect(await readNotice(db, orgA, theirs.id)).toBeNull();
    expect(await readNotice(db, orgB, own.id)).toBeNull();

    // Even with B's id and B's current version, A cannot change B's notice.
    const attempt = await saveNotice(db, {
      organizationId: orgA,
      id: theirs.id,
      ...fields({ text: 'taken over' }),
      expectedVersion: theirs.version,
      updatedBy: 'EMP-1',
    });
    expect(attempt).toBe('conflict');
    expect(await readNotice(db, orgB, theirs.id)).toMatchObject({ text: 'B notice', version: 1 });
    expect((await currentNotices(db, orgA, 'web', NOW)).map((row) => row.text)).toEqual([
      'A notice',
    ]);

    const stored = await db.select().from(notice).where(eq(notice.id, theirs.id));
    expect(stored[0]?.organizationId).toBe(orgB);
  });
});
