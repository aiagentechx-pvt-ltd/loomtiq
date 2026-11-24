import { createLocalJWKSet, decodeProtectedHeader, jwtVerify } from 'jose';
import { createTestIssuer, verifyTestToken } from '../src';

const user = {
  id: '018f0004-0001-7000-8000-000000000001',
  tenantId: '018f0001-0001-7000-8000-000000000001',
  loginId: 'EMP-0001',
};

const FORBIDDEN = ['role', 'roles', 'permission', 'permissions', 'branch', 'company'] as const;

describe('test issuer', () => {
  it('signs an EdDSA access token the API can verify from the public JWKS', async () => {
    const issuer = await createTestIssuer();
    const token = await issuer.issueAccessToken(user);
    const header = decodeProtectedHeader(token);
    expect(header.alg).toBe('EdDSA');
    expect(header.kid).toBe(issuer.jwks().keys[0]?.kid);
    expect(header.typ).toBeUndefined();

    const published = issuer.jwks();
    expect(published.keys[0]).not.toHaveProperty('d');
    const tampered = issuer.jwks();
    if (tampered.keys[0]) {
      tampered.keys[0].kid = 'changed';
    }
    expect(issuer.jwks().keys[0]?.kid).not.toBe('changed');

    const keys = createLocalJWKSet(issuer.jwks());
    const { payload } = await jwtVerify(token, keys, {
      issuer: issuer.issuer,
      audience: issuer.audience,
    });
    expect(payload.iss).toBe('http://127.0.0.1:3100/api/auth');
    expect(payload.aud).toBe('http://localhost:3000');
    expect(payload.sub).toBe(user.id);
    expect(payload.tenant_id).toBe(user.tenantId);
    expect(payload.exp).toBe((payload.iat ?? 0) + 900);
    expect(payload.azp).toBe('loomtiq-web');
    expect(payload.scope).toBe('openid offline_access');
    expect(payload.login_id).toBe(user.loginId);
    expect(payload).not.toHaveProperty('email');
    for (const claim of FORBIDDEN) {
      expect(payload).not.toHaveProperty(claim);
    }
    await expect(verifyTestToken(issuer, token)).resolves.toMatchObject({
      payload: { sub: user.id, tenant_id: user.tenantId },
    });

    const idToken = await issuer.issueIdToken({
      subject: user.id,
      nonce: 'nonce-1',
      audience: 'loomtiq-web',
    });
    const idHeader = decodeProtectedHeader(idToken);
    expect(idHeader.alg).toBe('EdDSA');
    expect(idHeader.kid).toBe(issuer.jwks().keys[0]?.kid);
    expect(idHeader.typ).toBeUndefined();
    const { payload: idPayload } = await jwtVerify(idToken, keys, {
      issuer: issuer.issuer,
      audience: 'loomtiq-web',
    });
    expect(idPayload.sub).toBe(user.id);
    expect(idPayload.nonce).toBe('nonce-1');
  });

  it('rejects a token from another issuer', async () => {
    const issuer = await createTestIssuer();
    const other = await createTestIssuer();
    const foreign = await other.issueAccessToken(user);
    await expect(verifyTestToken(issuer, foreign)).rejects.toThrow();
  });
});
