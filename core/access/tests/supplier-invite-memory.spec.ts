import { MemoryAdminApi } from '../ui/memory-admin-api';

const COMMAND_ID = '0199b2a0-7c31-7abc-8def-000000000001';

describe('SUP-W04 memory supplier invite', () => {
  it('SUP-W04 TC3 answers a repeat of the same command without a password', async () => {
    const memory = new MemoryAdminApi();
    const body = { commandId: COMMAND_ID, loginId: 'SUP-0001.asha' };
    const first = await memory.inviteSupplierUser(body);
    const again = await memory.inviteSupplierUser(body);
    expect(first.ok && first.data.issued?.temporaryPassword).toMatch(/\S/);
    expect(again.ok && again.data.issued).toBeNull();
    expect(again.ok && again.data.userId).toBe(first.ok && first.data.userId);
  });

  it('SUP-W04 TC3 refuses a repeat of the same command with a different body', async () => {
    const memory = new MemoryAdminApi();
    await memory.inviteSupplierUser({ commandId: COMMAND_ID, loginId: 'SUP-0001.asha' });
    const other = await memory.inviteSupplierUser({
      commandId: COMMAND_ID,
      loginId: 'SUP-0001.ravi',
    });
    expect(other).toMatchObject({ ok: false, failure: { code: 'idempotency_conflict' } });
  });
});
