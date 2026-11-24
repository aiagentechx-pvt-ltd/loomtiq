import { describe, expect, it, vi } from 'vitest';
import { endOtherSessions, readProfile, setDefaultBranch } from './profile';

const profile = {
  employee: null,
  roles: [],
  branches: [{ id: '5f0c3f63-1a3c-4d38-9c1f-3a1a3a2a1001', code: '1001', name: 'Riverside plant' }],
  defaultBranchId: null,
  passwordChangedAt: null,
  lastSignInAt: null,
  otherSessions: 2,
};
const branchId = '5f0c3f63-1a3c-4d38-9c1f-3a1a3a2a1001';

const answer = (body: unknown, status = 200) =>
  vi.fn(async () =>
    status === 204
      ? new Response(null, { status })
      : new Response(JSON.stringify(body), { status }),
  );

describe('the profile client', () => {
  it('reads the profile in the contract shape, and throws on a refusal', async () => {
    await expect(readProfile(answer({ data: profile }))).resolves.toEqual(profile);
    await expect(readProfile(answer({ code: 'AUTH-001' }, 401))).rejects.toThrow('401');
    await expect(readProfile(answer({ data: { roles: [] } }))).rejects.toThrow();
  });

  it('sets the default branch, and hands back the field message of a WRITE-001', async () => {
    const ok = answer(null, 204);
    await expect(setDefaultBranch(branchId, ok)).resolves.toEqual({ ok: true });
    expect(ok).toHaveBeenCalledWith(
      '/auth/default-branch',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ branchId }),
      }),
    );
    const refused = answer(
      {
        code: 'WRITE-001',
        fields: [{ field: 'branchId', message: 'Choose one of your branches.' }],
      },
      400,
    );
    await expect(setDefaultBranch(branchId, refused)).resolves.toEqual({
      ok: false,
      message: 'Choose one of your branches.',
    });
    await expect(setDefaultBranch(branchId, answer({ code: 'X' }, 500))).resolves.toEqual({
      ok: false,
      message: null,
    });
  });

  it('clears the default with null', async () => {
    const ok = answer(null, 204);
    await setDefaultBranch(null, ok);
    expect(ok).toHaveBeenCalledWith(
      '/auth/default-branch',
      expect.objectContaining({ body: JSON.stringify({ branchId: null }) }),
    );
  });

  it('ends the other sessions and says how many', async () => {
    await expect(endOtherSessions(answer({ data: { ended: 2 } }))).resolves.toBe(2);
    await expect(endOtherSessions(answer({ code: 'X' }, 500))).resolves.toBeNull();
  });
});
