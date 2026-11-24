import { afterEach, vi } from 'vitest';
import { createHttpPasswordApi } from '@loomtiq/access/ui';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function stubFetch(answer: Response) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(answer);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const rules = {
  minLength: 10,
  upper: true,
  lower: true,
  digit: true,
  special: false,
  historyCount: 3,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('password rules client', () => {
  it('reads GET /auth/password-rules', async () => {
    const fetchMock = stubFetch(json(200, { data: rules }));
    expect(await createHttpPasswordApi().readRules()).toEqual({ ok: true, data: rules });
    expect(fetchMock).toHaveBeenCalledWith('/auth/password-rules', {
      credentials: 'same-origin',
    });
  });

  it('refuses rules that do not match the contract', async () => {
    stubFetch(json(200, { data: { ...rules, minLength: 'ten' } }));
    expect((await createHttpPasswordApi().readRules()).ok).toBe(false);
  });
});

describe('change password client', () => {
  const body = { currentPassword: 'Bb2@Bb2@', newPassword: 'Aa1!Aa1!Aa1!' };

  it('posts the passwords and answers ok on 204', async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }));
    expect(await createHttpPasswordApi().changePassword(body)).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith('/auth/change-password', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  });

  it('returns the rules not met from WRITE-001', async () => {
    const fields = [
      { field: 'newPassword', message: 'access.password.rule.tooShort' },
      { field: 'newPassword', message: 'access.password.rule.noDigit' },
    ];
    stubFetch(json(400, { code: 'WRITE-001', message: 'The request is not valid.', fields }));
    expect(await createHttpPasswordApi().changePassword(body)).toEqual({
      ok: false,
      kind: 'invalid',
      fields,
    });
  });

  it('says busy on 503, so the screen can ask to try again', async () => {
    stubFetch(json(503, { statusCode: 503, message: 'Too many password checks are in progress.' }));
    expect(await createHttpPasswordApi().changePassword(body)).toEqual({ ok: false, kind: 'busy' });
  });

  it('passes any other failure code through', async () => {
    stubFetch(json(401, { code: 'AUTH-007', message: 'Session ended.' }));
    expect(await createHttpPasswordApi().changePassword(body)).toEqual({
      ok: false,
      kind: 'failed',
      code: 'AUTH-007',
    });
  });

  it('reports a failure with no code when the body is not an envelope', async () => {
    stubFetch(new Response('gateway error', { status: 502 }));
    expect(await createHttpPasswordApi().changePassword(body)).toEqual({
      ok: false,
      kind: 'failed',
      code: null,
    });
  });
});
