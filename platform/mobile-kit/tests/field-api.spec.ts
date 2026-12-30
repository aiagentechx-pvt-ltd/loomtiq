import { z } from 'zod';
import {
  COMMAND_TIMEOUT_MS,
  FieldApiError,
  READ_TIMEOUT_MS,
  createFieldApi,
} from '../src/api/field-api';
import { SignInError, SignInErrorCode } from '../src/sign-in/sign-in-error';

const API = 'https://api.example.test';
const SECRET_TOKEN = 'secret-token-value';
const unitSchema = z.object({ unitId: z.string(), weight: z.string() });

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

function apiWith(fetchImpl: typeof fetch, accessToken = () => Promise.resolve(SECRET_TOKEN)) {
  return createFieldApi({ apiBaseUrl: API, accessToken, fetchImpl });
}

async function failureOf(promise: Promise<unknown>): Promise<FieldApiError> {
  const error: unknown = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof FieldApiError)) {
    throw new Error('Expected a FieldApiError.');
  }
  return error;
}

describe('field api', () => {
  it('KIT-FA02 TC1 returns the parsed data of a 200', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(json(200, { ['data']: { unitId: 'u1', weight: '1.500000' } })),
    );
    const unit = await apiWith(fetchImpl).read('/v1/units/u1', unitSchema);
    expect(unit).toEqual({ unitId: 'u1', weight: '1.500000' });
    expect(fetchImpl).toHaveBeenCalledWith(
      `${API}/v1/units/u1`,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('KIT-FA02 TC1 sends a json body and parses the reply', async () => {
    const fetchImpl = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(json(200, { ['data']: { unitId: 'u2', weight: '2.000000' } })),
    );
    const unit = await apiWith(fetchImpl).send('/v1/scan', { code: 'A1' }, unitSchema);
    expect(unit.unitId).toBe('u2');
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: '{"code":"A1"}' });
  });

  it('KIT-FA02 TC2 fails with the path of a mismatch and never names the token', async () => {
    const fetchImpl = () => Promise.resolve(json(200, { ['data']: { unitId: 'u1', weight: 5 } }));
    const error = await failureOf(apiWith(fetchImpl).read('/v1/units/u1', unitSchema));
    expect(error.kind).toBe('failed');
    expect(error.message).toContain('weight');
    expect(error.message).not.toContain(SECRET_TOKEN);
  });

  it('KIT-FA02 TC2 fails when the body has no data envelope', async () => {
    const error = await failureOf(
      apiWith(() => Promise.resolve(json(200, { unitId: 'u1' }))).read('/v1/units/u1', unitSchema),
    );
    expect(error.kind).toBe('failed');
  });

  it('#2038 TC4 reads an answer that has no data envelope, and refuses one of another shape', async () => {
    const api = apiWith(() => Promise.resolve(json(200, { unitId: 'u1', weight: '1' })));
    await expect(api.readPlain('/auth/menu', unitSchema)).resolves.toEqual({
      unitId: 'u1',
      weight: '1',
    });
    const enveloped = apiWith(() => Promise.resolve(json(200, { ['data']: {} })));
    expect((await failureOf(enveloped.readPlain('/auth/menu', unitSchema))).kind).toBe('failed');
  });

  it.each([
    [401, 'signed-out'],
    [403, 'forbidden'],
    [404, 'not-found'],
    [500, 'failed'],
  ])('KIT-FA02 TC3 names status %i as %s', async (status, kind) => {
    const error = await failureOf(
      apiWith(() => Promise.resolve(json(status, {}))).read('/v1/units/u1', unitSchema),
    );
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
  });

  it('KIT-FA02 TC3 keeps the code, field and message of a 422', async () => {
    const refusal = {
      code: 'route_not_allowed',
      message: 'This unit cannot go there.',
      fields: [{ field: 'locationId', message: 'wrong zone' }],
    };
    const error = await failureOf(
      apiWith(() => Promise.resolve(json(422, refusal))).send('/v1/put-away', {}, unitSchema),
    );
    expect(error).toMatchObject({
      kind: 'refused',
      code: 'route_not_allowed',
      field: 'locationId',
      message: 'This unit cannot go there.',
    });
  });

  it('KIT-FA02 TC3 keeps the code and field of a coded 400 as a refusal', async () => {
    const refusal = {
      code: 'WRITE-001',
      message: 'Check the form.',
      fields: [{ field: 'weight', message: 'not a number' }],
    };
    const error = await failureOf(
      apiWith(() => Promise.resolve(json(400, refusal))).send('/v1/put-away', {}, unitSchema),
    );
    expect(error).toMatchObject({ kind: 'refused', code: 'WRITE-001', field: 'weight' });
  });

  it('KIT-FA02 TC3 keeps the message of the first field of a coded 400, where the server puts its sentence', async () => {
    const refusal = {
      code: 'WRITE-001',
      message: 'The request is not valid.',
      fields: [
        { field: 'lines[0].toLocationId', message: 'Choose a place that can hold this unit.' },
        { field: 'businessDate', message: 'Not a date.' },
      ],
    };
    const error = await failureOf(
      apiWith(() => Promise.resolve(json(400, refusal))).send('/v1/put-away', {}, unitSchema),
    );
    expect(error.fieldMessage).toBe('Choose a place that can hold this unit.');
    expect(error.message).toBe('The request is not valid.');
  });

  it('KIT-FA02 TC3 has no field message when the refusal names no field', async () => {
    const error = await failureOf(
      apiWith(() => Promise.resolve(json(422, { code: 'route_not_allowed', message: 'No.' }))).send(
        '/v1/put-away',
        {},
        unitSchema,
      ),
    );
    expect(error.fieldMessage).toBeUndefined();
  });

  it('#420 TC6 a retryable conflict is not a refusal, so the command keeps its id', async () => {
    const conflict = { code: 'write_conflict_retry', message: 'Not saved. Try again.' };
    const error = await failureOf(
      apiWith(() => Promise.resolve(json(409, conflict))).send('/v1/put-away', {}, unitSchema),
    );
    expect(error).toMatchObject({ kind: 'failed', status: 409, ...conflict });
  });

  it('KIT-FA02 TC3 keeps the server code of a 403', async () => {
    const error = await failureOf(
      apiWith(() => Promise.resolve(json(403, { code: 'AUTH-005', message: 'No access.' }))).read(
        '/v1/units/u1',
        unitSchema,
      ),
    );
    expect(error).toMatchObject({ kind: 'forbidden', code: 'AUTH-005' });
  });

  it('KIT-FA02 TC3 reports a sign-in that has ended as signed-out, not unreachable', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(json(200, { ['data']: {} })));
    const ended = () =>
      Promise.reject(new SignInError(SignInErrorCode.signedOut, 'Sign in again.'));
    const error = await failureOf(apiWith(fetchImpl, ended).read('/v1/units/u1', unitSchema));
    expect(error.kind).toBe('signed-out');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('KIT-FA02 TC4 names a fetch that throws as unreachable', async () => {
    const error = await failureOf(
      apiWith(() => Promise.reject(new Error('Network request failed'))).read(
        '/v1/units/u1',
        unitSchema,
      ),
    );
    expect(error.kind).toBe('unreachable');
  });

  it('KIT-FA02 TC5 sends a fresh bearer token on every request', async () => {
    const tokens = ['token-one', 'token-two'];
    const accessToken = vi.fn(() => Promise.resolve(tokens.shift() ?? ''));
    const fetchImpl = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(json(200, { ['data']: { unitId: 'u1', weight: '1.000000' } })),
    );
    const api = apiWith(fetchImpl, accessToken);
    await api.read('/v1/units/u1', unitSchema);
    await api.read('/v1/units/u1', unitSchema);
    const sent = fetchImpl.mock.calls.map((call) =>
      new Headers(call[1]?.headers).get('authorization'),
    );
    expect(sent).toEqual(['Bearer token-one', 'Bearer token-two']);
  });

  describe('time limit', () => {
    beforeEach(() => {
      neverAnswers.mockClear();
      vi.useFakeTimers();
    });
    afterEach(() => vi.useRealTimers());

    const neverAnswers = vi.fn(
      (_url: RequestInfo | URL, _init?: RequestInit) => new Promise<Response>(() => undefined),
    );

    it('#898 TC1 a read that never answers fails as unreachable after the read limit', async () => {
      const failure = failureOf(apiWith(neverAnswers).read('/v1/units/u1', unitSchema));
      await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS - 1);
      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect((await failure).kind).toBe('unreachable');
      expect(neverAnswers.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('#898 TC1 a read whose body never arrives fails as unreachable after the limit', async () => {
      const hungBody = new Response(new ReadableStream({ start: () => undefined }), {
        status: 200,
      });
      const failure = failureOf(
        apiWith(() => Promise.resolve(hungBody)).read('/v1/units/u1', unitSchema),
      );
      await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
      expect((await failure).kind).toBe('unreachable');
    });

    it('#898 TC2 a command whose access token comes after the limit is never sent', async () => {
      let giveToken: (token: string) => void = () => undefined;
      const lateToken = () =>
        new Promise<string>((resolve) => {
          giveToken = resolve;
        });
      const failure = failureOf(
        apiWith(neverAnswers, lateToken).send('/v1/put-away', {}, unitSchema),
      );
      await vi.advanceTimersByTimeAsync(COMMAND_TIMEOUT_MS);
      expect((await failure).kind).toBe('unreachable');
      giveToken(SECRET_TOKEN);
      await vi.advanceTimersByTimeAsync(1);
      expect(neverAnswers).not.toHaveBeenCalled();
    });

    it('#898 TC2 a command that never answers fails as unreachable after the command limit, and a retry sends the same commandId', async () => {
      const body = { commandId: '0190a3c4-0000-7000-8000-000000000001', code: 'A1' };
      const api = apiWith(neverAnswers);
      const first = failureOf(api.send('/v1/put-away', body, unitSchema));
      await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
      // Still waiting: a command has longer than a read.
      expect(vi.getTimerCount()).toBe(1);
      expect(neverAnswers).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(COMMAND_TIMEOUT_MS - READ_TIMEOUT_MS);
      expect((await first).kind).toBe('unreachable');
      const retry = failureOf(api.send('/v1/put-away', body, unitSchema));
      await vi.advanceTimersByTimeAsync(COMMAND_TIMEOUT_MS);
      await retry;
      const sent = neverAnswers.mock.calls.map((call) => call[1]?.body);
      expect(sent).toEqual([JSON.stringify(body), JSON.stringify(body)]);
    });

    it('#898 TC3 an answer inside the limit is returned and leaves no timer running', async () => {
      const fetchImpl = () =>
        Promise.resolve(json(200, { ['data']: { unitId: 'u1', weight: '1.000000' } }));
      const unit = await apiWith(fetchImpl).read('/v1/units/u1', unitSchema);
      expect(unit.unitId).toBe('u1');
      expect(vi.getTimerCount()).toBe(0);
    });

    it('#898 TC3 a refused command inside the limit keeps its refusal and leaves no timer running', async () => {
      const refusal = { code: 'route_not_allowed', message: 'No.' };
      const error = await failureOf(
        apiWith(() => Promise.resolve(json(422, refusal))).send('/v1/put-away', {}, unitSchema),
      );
      expect(error.kind).toBe('refused');
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
