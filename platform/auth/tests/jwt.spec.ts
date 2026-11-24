import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { AUTH_TIME_SKEW_SECONDS, createAccessTokenVerifier, jwksUrlForIssuer } from '../src/jwt';
import { AuthError, AuthErrorCode } from '../src/errors';

const issuer = 'http://iam.test/api/auth';
const audience = 'http://api.test';
const clientId = 'loomtiq-web';
const subject = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e22';
const tenantId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e11';

type Alg = 'RS256' | 'EdDSA';
type SigningKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

async function verifier(alg: Alg = 'EdDSA') {
  const keys = await generateKeyPair(alg);
  const publicJwk = await exportJWK(keys.publicKey);
  publicJwk.alg = alg;
  publicJwk.kid = 'test';
  const access = createAccessTokenVerifier({
    issuer,
    accessAudience: audience,
    idTokenAudience: clientId,
    jwks: createLocalJWKSet({ keys: [publicJwk] }),
  });
  return { keys, access };
}

function sign(
  privateKey: SigningKey,
  claims: Record<string, unknown>,
  options: { audience: string; expiresIn?: string | number; alg?: Alg; issuer?: string },
): Promise<string> {
  const alg = options.alg ?? 'EdDSA';
  return new SignJWT(claims)
    .setProtectedHeader({ alg, kid: 'test' })
    .setIssuer(options.issuer ?? issuer)
    .setSubject(subject)
    .setAudience(options.audience)
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? '10m')
    .sign(privateKey);
}

describe('access token verification', () => {
  it('builds the remote JWKS url from the issuer', () => {
    expect(jwksUrlForIssuer(issuer)).toBe(`${issuer}/jwks`);
    expect(jwksUrlForIssuer(`${issuer}/`)).toBe(`${issuer}/jwks`);
  });

  it('reads sub, tenant_id, login_id and exp from an injected local JWKS', async () => {
    const { keys, access } = await verifier();
    const token = await sign(
      keys.privateKey,
      { tenant_id: tenantId, login_id: 'EMP-0001', name: 'Dev' },
      { audience },
    );
    const verified = await access.verifyAccessToken(token);
    expect(verified).toEqual({
      subject,
      tenantId,
      loginId: 'EMP-0001',
      expiresAt: verified.expiresAt,
    });
    expect(Object.keys(verified).sort()).toEqual(['expiresAt', 'loginId', 'subject', 'tenantId']);
    expect(verified.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('rejects an RS256 access token', async () => {
    const { keys, access } = await verifier('RS256');
    const token = await sign(
      keys.privateKey,
      { tenant_id: tenantId, login_id: 'EMP-0001' },
      { audience, alg: 'RS256' },
    );
    await expect(access.verifyAccessToken(token)).rejects.toMatchObject({
      code: AuthErrorCode.invalidToken,
    });
  });

  it('rejects an RS256 id token', async () => {
    const { keys, access } = await verifier('RS256');
    const token = await new SignJWT({ nonce: 'nonce-1' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer(issuer)
      .setSubject(subject)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(keys.privateKey);
    await expect(access.verifyIdToken(token, 'nonce-1')).rejects.toMatchObject({
      code: AuthErrorCode.invalidToken,
    });
  });

  it.each(['role', 'roles', 'permission', 'permissions', 'branch', 'company'])(
    'rejects an access token that carries %s',
    async (claim) => {
      const { keys, access } = await verifier();
      const token = await sign(
        keys.privateKey,
        { tenant_id: tenantId, [claim]: claim === 'roles' ? ['owner'] : 'nope' },
        { audience },
      );
      await expect(access.verifyAccessToken(token)).rejects.toMatchObject({
        code: AuthErrorCode.invalidToken,
      });
    },
  );

  it('rejects a token for a different audience', async () => {
    const { keys, access } = await verifier();
    const signed = await sign(
      keys.privateKey,
      { tenant_id: tenantId },
      { audience: 'http://other' },
    );
    await expect(access.verifyAccessToken(signed)).rejects.toMatchObject({
      code: AuthErrorCode.invalidToken,
    });
  });

  it('rejects a token for a different issuer', async () => {
    const { keys, access } = await verifier();
    const token = await sign(
      keys.privateKey,
      { tenant_id: tenantId },
      { audience, issuer: 'http://other.test/api/auth' },
    );
    await expect(access.verifyAccessToken(token)).rejects.toMatchObject({
      code: AuthErrorCode.invalidToken,
    });
  });

  it('rejects an expired token', async () => {
    const { keys, access } = await verifier();
    const token = await sign(
      keys.privateKey,
      { tenant_id: tenantId },
      { audience, expiresIn: -10 },
    );
    await expect(access.verifyAccessToken(token)).rejects.toBeInstanceOf(AuthError);
  });

  it('rejects a token without tenant_id', async () => {
    const { keys, access } = await verifier();
    const token = await sign(keys.privateKey, { login_id: 'EMP-0001' }, { audience });
    await expect(access.verifyAccessToken(token)).rejects.toMatchObject({
      code: AuthErrorCode.missingClaims,
    });
  });

  it('checks the id token nonce against the client id audience', async () => {
    const { keys, access } = await verifier();
    const token = await new SignJWT({ nonce: 'nonce-1' })
      .setProtectedHeader({ alg: 'EdDSA', kid: 'test' })
      .setIssuer(issuer)
      .setSubject(subject)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(keys.privateKey);
    await expect(access.verifyIdToken(token, 'nonce-1')).resolves.toEqual({ keepSignedIn: false });
    await expect(access.verifyIdToken(token, 'other')).rejects.toMatchObject({
      code: AuthErrorCode.invalidCallback,
    });
  });

  describe('auth_time, when the sign-in must be fresh', () => {
    const startedAt = new Date('2026-11-23T08:00:00.000Z');
    const at = Math.floor(startedAt.getTime() / 1000);

    async function idToken(claims: Record<string, unknown>) {
      const { keys, access } = await verifier();
      const token = await new SignJWT({ nonce: 'nonce-1', ...claims })
        .setProtectedHeader({ alg: 'EdDSA', kid: 'test' })
        .setIssuer(issuer)
        .setSubject(subject)
        .setAudience(clientId)
        .setIssuedAt()
        .setExpirationTime('10m')
        .sign(keys.privateKey);
      return { access, token };
    }

    it('accepts a password typed after the sign-in began, and within the clock skew before it', async () => {
      for (const authTime of [at, at + 30, at - AUTH_TIME_SKEW_SECONDS]) {
        const { access, token } = await idToken({ auth_time: authTime });
        await expect(
          access.verifyIdToken(token, 'nonce-1', { authenticatedSince: startedAt }),
        ).resolves.toEqual({ keepSignedIn: false });
      }
    });

    it('refuses a token with no auth_time, a non-number, or one older than the sign-in', async () => {
      for (const claims of [
        {},
        { auth_time: 'now' },
        { auth_time: at - AUTH_TIME_SKEW_SECONDS - 1 },
        { auth_time: at - 3600 },
      ]) {
        const { access, token } = await idToken(claims);
        await expect(
          access.verifyIdToken(token, 'nonce-1', { authenticatedSince: startedAt }),
        ).rejects.toMatchObject({ code: AuthErrorCode.invalidCallback });
      }
    });

    it('asks nothing of auth_time when the caller gives no start', async () => {
      const { access, token } = await idToken({});
      await expect(access.verifyIdToken(token, 'nonce-1')).resolves.toEqual({
        keepSignedIn: false,
      });
    });
  });

  describe('keep_signed_in claim', () => {
    async function withClaim(claims: Record<string, unknown>) {
      const { keys, access } = await verifier();
      const token = await new SignJWT({ nonce: 'nonce-1', ...claims })
        .setProtectedHeader({ alg: 'EdDSA', kid: 'test' })
        .setIssuer(issuer)
        .setSubject(subject)
        .setAudience(clientId)
        .setIssuedAt()
        .setExpirationTime('10m')
        .sign(keys.privateKey);
      return { access, token };
    }

    it('reads true and false, and treats an absent claim as false', async () => {
      for (const [claims, keepSignedIn] of [
        [{ keep_signed_in: true }, true],
        [{ keep_signed_in: false }, false],
        [{}, false],
      ] as const) {
        const { access, token } = await withClaim(claims);
        await expect(access.verifyIdToken(token, 'nonce-1')).resolves.toEqual({ keepSignedIn });
      }
    });

    it('refuses a claim that is not a boolean', async () => {
      for (const value of ['true', 1, null]) {
        const { access, token } = await withClaim({ keep_signed_in: value });
        await expect(access.verifyIdToken(token, 'nonce-1')).rejects.toMatchObject({
          code: AuthErrorCode.invalidCallback,
        });
      }
    });
  });
});
