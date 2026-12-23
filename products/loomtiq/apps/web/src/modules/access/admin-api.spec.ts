import { afterEach, vi } from 'vitest';
import { createHttpAdminApi } from '@loomtiq/access/ui';
import type { CreateUserInput, ResetPasswordInput } from '@loomtiq/contracts';

const USER_ID = '22222222-2222-4222-8222-222222222222';
const issued = { temporaryPassword: 'ABCD-EFGH-JKLM', expiresAt: '2026-11-22T10:00:00.000Z' };
const savedUser = { id: USER_ID, employeeCode: 'EMP-0042', displayName: 'New User' };
const refusal = {
  code: 'WRITE-001',
  message: 'The request is not valid.',
  fields: [{ field: 'employeeCode', message: 'This employee code is not known.' }],
};

const resetBody: ResetPasswordInput = {
  commandId: '01980000-0000-7000-8000-000000000001',
  identityCheck: {
    checkedBy: 'Desk Dev',
    method: 'id-card-seen',
    checkedAt: '2026-11-19T10:00:00.000Z',
  },
};
const createBody: CreateUserInput = {
  identityCheck: resetBody.identityCheck,
  employeeCode: 'EMP-0042',
  email: null,
  displayName: 'New User',
  assignments: [{ level: 'corporate', roleId: '11111111-1111-4111-8111-111111111111' }],
};

/** Answers with a real `Response`, whose body can be read only once. */
function stubFetch(status: number, body: unknown) {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('user administration client', () => {
  it('#1027 TC1 returns the created user with the issued password', async () => {
    const fetchMock = stubFetch(200, { ['data']: savedUser, issued });
    expect(await createHttpAdminApi().createUser(createBody)).toEqual({
      ok: true,
      ['data']: { user: savedUser, issued },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('#1027 TC2 returns the issued password of a reset', async () => {
    const fetchMock = stubFetch(200, { ['data']: savedUser, issued });
    expect(await createHttpAdminApi().resetPassword(USER_ID, resetBody)).toEqual({
      ok: true,
      ['data']: issued,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('#1064 TC2 returns no password when the server had answered the command before', async () => {
    stubFetch(200, { ['data']: savedUser, issued: null });
    expect(await createHttpAdminApi().resetPassword(USER_ID, resetBody)).toEqual({
      ok: true,
      ['data']: null,
    });
  });

  it('#1064 refuses a reset answer that does not say whether a password was issued', async () => {
    stubFetch(200, { ['data']: savedUser });
    expect(await createHttpAdminApi().resetPassword(USER_ID, resetBody)).toMatchObject({
      ok: false,
    });
  });

  it('#1027 TC3 returns the code and fields of a refused create', async () => {
    stubFetch(400, refusal);
    expect(await createHttpAdminApi().createUser(createBody)).toEqual({
      ok: false,
      failure: refusal,
    });
  });

  it('#1027 TC3 returns the code and fields of a refused reset', async () => {
    stubFetch(400, refusal);
    expect(await createHttpAdminApi().resetPassword(USER_ID, resetBody)).toEqual({
      ok: false,
      failure: refusal,
    });
  });
});
