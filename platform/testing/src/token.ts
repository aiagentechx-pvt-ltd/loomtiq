import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  jwtVerify,
  SignJWT,
  type JWK,
  type JWTPayload,
} from 'jose';
import { RejectedTestTokenError } from './errors';

const DEFAULT_ISSUER = 'http://127.0.0.1:3100/api/auth';
const DEFAULT_AUDIENCE = 'http://localhost:3000';
const ACCESS_TOKEN_SECONDS = 15 * 60;

export interface TestAccessUser {
  id: string;
  tenantId: string;
  /** The employee code, which IAM puts in the `login_id` claim. */
  loginId?: string;
  /** Older callers pass an email; it stands in for the login ID. */
  email?: string;
}

export interface TestIssuer {
  issuer: string;
  audience: string;
  jwks(): { keys: JWK[] };
  issueAccessToken(user: TestAccessUser): Promise<string>;
  /** Id token for the same key. `audience` is the OIDC client id, not the API audience. */
  /** `authTime` is seconds since the epoch: omitted it is now, and `null` leaves the claim out. */
  issueIdToken(input: {
    subject: string;
    nonce: string;
    audience: string;
    authTime?: number | null;
    /** The `keep_signed_in` claim as IAM sets it. Omitted leaves the claim out; any value is signed as given. */
    keepSignedIn?: unknown;
  }): Promise<string>;
}

export interface TestIssuerOptions {
  issuer?: string;
  audience?: string;
}

/**
 * Signs an access token the way IAM does: EdDSA / Ed25519, `kid` in the header,
 * no `typ`, issuer `${IAM_BASE_URL}/api/auth`, audience `IAM_API_AUDIENCE`,
 * and `tenant_id`. The private key stays in memory. `issueIdToken` signs with that same key.
 */
export async function createTestIssuer(options: TestIssuerOptions = {}): Promise<TestIssuer> {
  const { publicKey, privateKey } = await generateKeyPair('EdDSA', { crv: 'Ed25519' });
  const kid = crypto.randomUUID();
  const exported = await exportJWK(publicKey);
  const { d: _privateMaterial, ...publicJwk } = exported;
  const jwk: JWK = { ...publicJwk, alg: 'EdDSA', kid, use: 'sig' };
  const issuer = options.issuer ?? DEFAULT_ISSUER;
  const audience = options.audience ?? DEFAULT_AUDIENCE;

  return {
    issuer,
    audience,
    jwks() {
      return { keys: [{ ...jwk }] };
    },
    issueAccessToken(user) {
      const loginId = user.loginId ?? user.email;
      if (!loginId) {
        throw new Error('A test access token needs a loginId.');
      }
      const issuedAt = Math.floor(Date.now() / 1000);
      return new SignJWT({
        tenant_id: user.tenantId,
        login_id: loginId,
        scope: 'openid offline_access',
        azp: 'loomtiq-web',
      })
        .setProtectedHeader({ alg: 'EdDSA', kid })
        .setSubject(user.id)
        .setIssuer(issuer)
        .setAudience(audience)
        .setIssuedAt(issuedAt)
        .setExpirationTime(issuedAt + ACCESS_TOKEN_SECONDS)
        .sign(privateKey);
    },
    issueIdToken(input) {
      const issuedAt = Math.floor(Date.now() / 1000);
      const authTime = input.authTime === undefined ? issuedAt : input.authTime;
      return new SignJWT({
        nonce: input.nonce,
        ...(authTime === null ? {} : { auth_time: authTime }),
        ...(input.keepSignedIn === undefined ? {} : { keep_signed_in: input.keepSignedIn }),
      })
        .setProtectedHeader({ alg: 'EdDSA', kid })
        .setSubject(input.subject)
        .setIssuer(issuer)
        .setAudience(input.audience)
        .setIssuedAt(issuedAt)
        .setExpirationTime(issuedAt + ACCESS_TOKEN_SECONDS)
        .sign(privateKey);
    },
  };
}

export async function verifyTestToken(
  issuer: TestIssuer,
  token: string,
): Promise<{ payload: JWTPayload }> {
  const keys = createLocalJWKSet(issuer.jwks());
  return jwtVerify(token, keys, { issuer: issuer.issuer, audience: issuer.audience });
}

/** Verify the token with this issuer and require `sub` and `tenant_id` to match the user. */
export async function requireTestToken(
  issuer: TestIssuer,
  token: string,
  user: { id: string; tenantId: string },
): Promise<JWTPayload> {
  try {
    const { payload } = await verifyTestToken(issuer, token);
    if (payload.sub !== user.id || payload.tenant_id !== user.tenantId) {
      throw new RejectedTestTokenError();
    }
    return payload;
  } catch (error) {
    if (error instanceof RejectedTestTokenError) {
      throw error;
    }
    throw new RejectedTestTokenError();
  }
}
