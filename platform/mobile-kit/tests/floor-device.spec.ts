import { READ_TIMEOUT_MS, SignInError, SignInErrorCode, readFloorDevice } from '../src';

const issuer = 'https://iam.example/api/auth';
const deviceCredential = 'device-credential-secret';
const deviceAnswer = {
  locationLabel: 'Main gate',
  branchId: '0190a3c4-0000-7000-8000-000000000001',
  pinLength: 4,
  codePinAllowed: true,
  idleMinutes: 5,
  absoluteHours: 12,
  warnSeconds: 90,
  recent: [{ userId: '0190a3c4-0000-7000-8000-000000000002', displayName: 'Asha', initials: 'A' }],
};

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function readWith(fetchImpl: typeof fetch) {
  return readFloorDevice({ issuer, deviceCredential, fetchImpl });
}

/** The error of a read that must fail. */
async function failureOf(fetchImpl: typeof fetch): Promise<SignInError> {
  try {
    await readWith(fetchImpl);
  } catch (error) {
    if (error instanceof SignInError) {
      return error;
    }
    throw error;
  }
  throw new Error('The device read did not fail.');
}

describe('floor device read', () => {
  it('#644 TC1 a good answer gives the place, the policy and the recent people', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(answer(200, deviceAnswer));

    await expect(readWith(fetchImpl)).resolves.toEqual(deviceAnswer);

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe(`${issuer}/floor/device`);
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'manual' });
    expect(init?.body).toBe(JSON.stringify({ deviceCredential }));
  });

  it('#644 TC1 an issuer with a trailing slash reads the same address', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(answer(200, deviceAnswer));

    await readFloorDevice({ issuer: `${issuer}/`, deviceCredential, fetchImpl });

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${issuer}/floor/device`);
  });

  it('#644 TC2 an issuer that is not https is refused before the credential is sent', async () => {
    const fetchImpl = vi.fn<typeof fetch>();

    await expect(
      readFloorDevice({ issuer: 'http://iam.example/api/auth', deviceCredential, fetchImpl }),
    ).rejects.toMatchObject({ code: SignInErrorCode.invalidSettings });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('#644 TC1 an answer with a field this app does not know yet is still read', async () => {
    const fetchImpl = () => Promise.resolve(answer(200, { ...deviceAnswer, later: true }));

    await expect(readWith(fetchImpl)).resolves.toEqual(deviceAnswer);
  });

  it('#651 TC6 the warning time is 60 seconds when the identity provider does not send it', async () => {
    const { warnSeconds: _left, ...olderAnswer } = deviceAnswer;
    const fetchImpl = () => Promise.resolve(answer(200, olderAnswer));

    await expect(readWith(fetchImpl)).resolves.toMatchObject({ warnSeconds: 60 });
  });

  it('#644 TC2 an answer of another shape fails and names the field that differs', async () => {
    const failure = await failureOf(() =>
      Promise.resolve(answer(200, { ...deviceAnswer, pinLength: 'four' })),
    );

    expect(failure.code).toBe(SignInErrorCode.providerFailed);
    expect(failure.message).toContain('pinLength');
  });

  it('#644 TC3 a refused credential says the device is refused', async () => {
    const failure = await failureOf(() => Promise.resolve(answer(401, { code: 'INVALID_DEVICE' })));

    expect(failure.code).toBe(SignInErrorCode.deviceRefused);
  });

  it.each([
    ['a 401 that is not about the device', answer(401, { code: 'PROXY_LOGIN' })],
    ['a redirect', new Response(null, { status: 308, headers: { location: 'http://other' } })],
    ['a server error', new Response('<html>', { status: 502 })],
  ])('#644 TC3 %s does not say the device is refused', async (_name, response) => {
    const failure = await failureOf(() => Promise.resolve(response));

    expect(failure.code).toBe(SignInErrorCode.providerFailed);
    expect(failure.message).toContain(String(response.status));
  });

  it('#644 TC3 too many reads say to wait, not that the device is refused', async () => {
    const failure = await failureOf(() => Promise.resolve(answer(429, { code: 'RATE_LIMITED' })));

    expect(failure.code).toBe(SignInErrorCode.throttled);
  });

  it('#644 TC4 a connection lost while the answer is read is unreachable', async () => {
    const cutOff = answer(200, deviceAnswer);
    vi.spyOn(cutOff, 'text').mockRejectedValue(new TypeError('Network request failed'));

    expect((await failureOf(() => Promise.resolve(cutOff))).code).toBe(SignInErrorCode.unreachable);
  });

  it('#644 TC4 no network says the server is unreachable', async () => {
    const failure = await failureOf(() => Promise.reject(new TypeError('Network request failed')));

    expect(failure.code).toBe(SignInErrorCode.unreachable);
  });

  it('#644 TC4 a server that never answers is unreachable after the read limit', async () => {
    vi.useFakeTimers();
    try {
      const failure = failureOf(() => new Promise(() => undefined));
      await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);

      expect((await failure).code).toBe(SignInErrorCode.unreachable);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['refused', answer(401, { code: 'INVALID_DEVICE' })],
    ['misshapen', answer(200, { echoed: deviceCredential })],
  ])('#644 TC2 a %s answer never puts the credential in the error', async (_name, response) => {
    const failure = await failureOf(() => Promise.resolve(response));

    expect(failure.message).not.toContain(deviceCredential);
  });
});
