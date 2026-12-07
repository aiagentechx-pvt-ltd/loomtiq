import { listRecordHistory, withAuditedTransaction } from '@loomtiq/audit';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { AdminDeps, AdminPrincipal } from '../../application/admin';
import {
  IdentityDirectoryError,
  type CreateNoticeRecordInput,
  type IdentityDirectory,
  type NoticeRecord,
  type SaveNoticeRecordInput,
} from '../../application/identity';
import { createNotice, listNotices, updateNotice } from '../../application/notices';
import { noticesEdit, noticesSave, noticesView, permissions } from '../../domain/permissions';
import { PRODUCT_KEY } from '../product-key';

const database = useTestDatabase();

const FROM = '2026-11-22T00:00:00.000Z';
const TO = '2026-11-23T00:00:00.000Z';

describe('sign-in notices', () => {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);
  const resolver: ScopeResolver = {
    resolve: (auth) =>
      Promise.resolve({
        branchIds: auth.assignment.level === 'branch' ? [auth.assignment.branchId] : [],
        companyIds: [],
      }),
  };
  const everything = new Set(permissions.map((item) => permissionKey(item)));
  const body = { text: 'Maintenance tonight', validFrom: FROM, validTo: TO, application: null };

  beforeEach(async () => {
    await database.reset();
  });

  it('creates a notice, returns it in the contract shape, and audits every field', async () => {
    const { deps, directory } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const created = await createNotice(deps, actor, { ...body, application: 'web' });
    expect(created.data).toEqual({
      id: expect.any(String),
      text: 'Maintenance tonight',
      validFrom: FROM,
      validTo: TO,
      application: 'web',
      version: 1,
    });
    const stored = directory.all(tenantId);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ updatedBy: 'EMP-1', application: 'web' });

    const history = await historyFor(tenantId, actor, stored[0]?.id ?? '');
    expect(history.items.map((item) => [item.fieldName, item.before, item.after])).toEqual(
      expect.arrayContaining([
        ['text', null, 'Maintenance tonight'],
        ['valid_from', null, FROM],
        ['valid_to', null, TO],
        ['application', null, 'web'],
      ]),
    );
  });

  it('lists by state, with current as the default, and shapes each notice', async () => {
    const { deps, directory } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    await createNotice(deps, actor, body);
    const listed = await listNotices(deps, actor, {});
    expect(listed.data).toHaveLength(1);
    expect(directory.lastState).toBe('current');
    for (const state of ['current', 'scheduled', 'past', 'all']) {
      await listNotices(deps, actor, { state });
      expect(directory.lastState).toBe(state);
    }
    await expect(listNotices(deps, actor, { state: 'later' })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'state', message: expect.any(String) }],
    });
  });

  it('edits a notice and audits only what changed, before and after', async () => {
    const { deps } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const created = (await createNotice(deps, actor, body)).data as { id: string };
    const edited = await updateNotice(deps, actor, created.id, {
      ...body,
      text: 'Maintenance moved',
      validTo: null,
      version: 1,
    });
    expect(edited.data).toMatchObject({ text: 'Maintenance moved', validTo: null, version: 2 });
    const history = await historyFor(tenantId, actor, created.id);
    const changes = history.items.map((item) => [item.fieldName, item.before, item.after]);
    expect(changes).toEqual(
      expect.arrayContaining([
        ['text', 'Maintenance tonight', 'Maintenance moved'],
        ['valid_to', TO, null],
      ]),
    );
    expect(changes).not.toContainEqual(['valid_from', FROM, FROM]);
  });

  it('refuses a stale version as WRITE-003 with the conflict details, and saves nothing', async () => {
    const { deps, directory } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const created = (await createNotice(deps, actor, body)).data as { id: string };
    await updateNotice(deps, actor, created.id, { ...body, text: 'First', version: 1 });
    await expect(
      updateNotice(deps, actor, created.id, { ...body, text: 'Second', version: 1 }),
    ).rejects.toMatchObject({
      code: 'WRITE-003',
      conflict: { version: 2, changedBy: { type: 'user', displayName: 'EMP-1' } },
    });
    expect(directory.all(tenantId)[0]).toMatchObject({ text: 'First', version: 2 });
  });

  it('answers a save lost to a concurrent change as WRITE-003 too', async () => {
    const { deps, directory } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const created = (await createNotice(deps, actor, body)).data as { id: string };
    directory.beforeNextSave(() => directory.touch(tenantId, created.id, 'someone else'));
    await expect(
      updateNotice(deps, actor, created.id, { ...body, text: 'Mine', version: 1 }),
    ).rejects.toMatchObject({ code: 'WRITE-003', conflict: { version: 2 } });
    expect(directory.all(tenantId)[0]?.text).toBe(body.text);
  });

  it('refuses invalid input with one fields entry each, and saves nothing', async () => {
    const { deps, directory } = setup();
    const tenantId = uuidv7();
    const actor = principal(tenantId);
    const refused = async (patch: Record<string, unknown>, field: string) => {
      await expect(createNotice(deps, actor, { ...body, ...patch })).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field, message: expect.any(String) }],
      });
    };
    await refused({ text: '' }, 'text');
    await refused({ text: '   ' }, 'text');
    await refused({ text: 'x'.repeat(501) }, 'text');
    await refused({ validTo: FROM }, 'validTo');
    await refused({ validTo: '2026-11-21T00:00:00.000Z' }, 'validTo');
    await refused({ application: 'kiosk' }, 'application');
    await refused({ validFrom: 'tomorrow' }, 'validFrom');
    expect(directory.all(tenantId)).toHaveLength(0);

    await expect(
      createNotice(deps, actor, { ...body, text: 'x'.repeat(500) }),
    ).resolves.toBeDefined();
    const created = directory.all(tenantId)[0];
    await expect(
      updateNotice(deps, actor, created?.id ?? '', { ...body, validTo: FROM, version: 1 }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'validTo' }] });
    await expect(
      updateNotice(deps, actor, created?.id ?? '', { ...body, version: 0 }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'version' }] });
  });

  it('answers a notice that does not exist as WRITE-002', async () => {
    const { deps } = setup();
    await expect(
      updateNotice(deps, principal(uuidv7()), uuidv7(), { ...body, version: 1 }),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
  });

  it('turns a refusal from IAM into WRITE-001', async () => {
    const { deps, directory } = setup();
    directory.failNextWrite(new IdentityDirectoryError('text', 'IAM refused the text.'));
    await expect(createNotice(deps, principal(uuidv7()), body)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'text' }],
    });
  });

  it('never lets one customer read or change another, whatever the body names', async () => {
    const { deps, directory } = setup();
    const tenantA = uuidv7();
    const tenantB = uuidv7();
    const own = (await createNotice(deps, principal(tenantA), body)).data as { id: string };
    expect((await listNotices(deps, principal(tenantB), { state: 'all' })).data).toEqual([]);

    // B names A's notice id, and A's organisation in the body.
    await expect(
      updateNotice(deps, principal(tenantB), own.id, {
        ...body,
        text: 'taken over',
        version: 1,
        tenantId: tenantA,
        organizationId: tenantA,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    expect(directory.all(tenantA)[0]).toMatchObject({ text: body.text, version: 1 });

    await createNotice(deps, principal(tenantB), { ...body, organizationId: tenantA });
    expect(directory.all(tenantA)).toHaveLength(1);
    expect(directory.all(tenantB)).toHaveLength(1);
  });

  it('refuses a user without the key, and a user outside the corporate scope', async () => {
    const { deps, directory } = setup();
    const tenantId = uuidv7();
    const without = (key: string) =>
      principal(tenantId, new Set([...everything].filter((item) => item !== key)));
    const created = (await createNotice(deps, principal(tenantId), body)).data as { id: string };

    await expect(listNotices(deps, without(permissionKey(noticesView)), {})).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(
      createNotice(deps, without(permissionKey(noticesSave)), body),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      updateNotice(deps, without(permissionKey(noticesEdit)), created.id, {
        ...body,
        version: 1,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    // Viewing is not saving, and saving is not editing.
    const viewOnly = principal(tenantId, new Set([permissionKey(noticesView)]));
    await expect(createNotice(deps, viewOnly, body)).rejects.toMatchObject({ code: 'AUTH-005' });
    const saveOnly = principal(tenantId, new Set([permissionKey(noticesSave)]));
    await expect(
      updateNotice(deps, saveOnly, created.id, { ...body, version: 1 }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });

    const branchId = uuidv7();
    const branch: AdminPrincipal = {
      loginId: 'EMP-1',
      permissions: everything,
      auth: { tenantId, userId: uuidv7(), assignment: { level: 'branch', branchId } },
      scope: { branchIds: [branchId], companyIds: [] },
    };
    await expect(listNotices(deps, branch, {})).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(createNotice(deps, branch, body)).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      updateNotice(deps, branch, created.id, { ...body, version: 1 }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(directory.all(tenantId)).toHaveLength(1);
    expect(directory.all(tenantId)[0]?.version).toBe(1);
  });

  function setup(): { deps: AdminDeps; directory: NoticeDirectory } {
    const directory = new NoticeDirectory();
    const deps: AdminDeps = {
      db: database.app,
      catalogue,
      resolver,
      identity: directory,
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve('2026-11-22'),
    };
    return { deps, directory };
  }

  function principal(tenantId: string, granted: ReadonlySet<string> = everything): AdminPrincipal {
    return {
      loginId: 'EMP-1',
      permissions: granted,
      auth: { tenantId, userId: uuidv7(), assignment: { level: 'corporate' } },
      scope: { branchIds: [], companyIds: [] },
    };
  }

  function historyFor(tenantId: string, actor: AdminPrincipal, entityId: string) {
    return withAuditedTransaction(
      database.app,
      { tenantId, userId: actor.auth?.userId ?? '', assignment: { level: 'corporate' } },
      resolver,
      { type: 'user', id: actor.auth?.userId ?? '', label: 'EMP-1' },
      (tx) =>
        listRecordHistory(tx, { module: 'access', entity: 'notice', entityId, limit: 50 }, []),
    );
  }
});

/** IAM's notice store, in memory: rows keyed by organisation, and a save that checks the version as one step. */
class NoticeDirectory implements IdentityDirectory {
  private readonly rows = new Map<string, NoticeRecord[]>();
  private before: (() => void) | null = null;
  private failure: Error | null = null;
  lastState: string | null = null;

  all(organizationId: string): NoticeRecord[] {
    return this.rows.get(organizationId) ?? [];
  }

  beforeNextSave(run: () => void): void {
    this.before = run;
  }

  failNextWrite(error: Error): void {
    this.failure = error;
  }

  /** Another caller changes the notice. */
  touch(organizationId: string, id: string, updatedBy: string): void {
    const row = this.all(organizationId).find((item) => item.id === id);
    if (row) {
      row.version += 1;
      row.updatedBy = updatedBy;
    }
  }

  listNotices(input: { organizationId: string; state: string }): Promise<NoticeRecord[]> {
    this.lastState = input.state;
    return Promise.resolve([...this.all(input.organizationId)]);
  }

  readNotice(input: { organizationId: string; id: string }): Promise<NoticeRecord | null> {
    const row = this.all(input.organizationId).find((item) => item.id === input.id);
    return Promise.resolve(row ? { ...row } : null);
  }

  createNotice(input: CreateNoticeRecordInput): Promise<NoticeRecord> {
    if (this.failure) {
      const failure = this.failure;
      this.failure = null;
      return Promise.reject(failure);
    }
    const row: NoticeRecord = {
      id: uuidv7(),
      application: input.application,
      text: input.text,
      validFrom: input.validFrom,
      validTo: input.validTo,
      version: 1,
      updatedAt: new Date(),
      updatedBy: input.createdBy,
    };
    this.rows.set(input.organizationId, [...this.all(input.organizationId), row]);
    return Promise.resolve({ ...row });
  }

  saveNotice(input: SaveNoticeRecordInput): Promise<NoticeRecord | 'conflict'> {
    this.before?.();
    this.before = null;
    const row = this.all(input.organizationId).find((item) => item.id === input.id);
    if (!row || row.version !== input.expectedVersion) {
      return Promise.resolve('conflict');
    }
    Object.assign(row, {
      application: input.application,
      text: input.text,
      validFrom: input.validFrom,
      validTo: input.validTo,
      version: row.version + 1,
      updatedAt: new Date(),
      updatedBy: input.updatedBy,
    });
    return Promise.resolve({ ...row });
  }

  readPolicy(): Promise<never> {
    return Promise.reject(new Error('policy is not used here'));
  }
  savePolicy(): Promise<never> {
    return Promise.reject(new Error('policy is not used here'));
  }

  changePassword(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  takeSignInEvents(): Promise<never[]> {
    return Promise.resolve([]);
  }

  acknowledgeSignInEvents(): Promise<void> {
    return Promise.resolve();
  }

  readPasswordChangedAt(): Promise<null> {
    return Promise.resolve(null);
  }

  countOtherSessions(): Promise<number> {
    return Promise.resolve(0);
  }

  endOtherSessions(): Promise<{ endedRefreshTokenIds: string[] }> {
    return Promise.resolve({ endedRefreshTokenIds: [] });
  }

  endSignIns(): Promise<void> {
    return Promise.resolve();
  }

  checkUnlockPassword(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  createLogin(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  issueTemporaryPassword(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  updateLogin(): Promise<void> {
    return Promise.resolve();
  }
  discardLogin(): Promise<void> {
    return Promise.resolve();
  }
  revokeSessions(): Promise<void> {
    return Promise.resolve();
  }
  disableLogin(): Promise<void> {
    return Promise.resolve();
  }
  enableLogin(): Promise<void> {
    return Promise.resolve();
  }
  findLoginUserId(): Promise<string | null> {
    return Promise.resolve(null);
  }
}
