import { isUuid } from './uuid';
import { AuthError, AuthErrorCode } from './errors';

export interface VerifiedAccessToken {
  subject: string;
  tenantId: string;
  /** The login ID (employee code) from the `login_id` claim. */
  loginId: string | null;
  expiresAt: Date;
}

/** What the product reads from a verified ID token. */
export interface VerifiedIdToken {
  /** The `keep_signed_in` claim IAM puts in the ID token of a sign-in whose "Keep me logged in" box was ticked. Absent is false. */
  keepSignedIn: boolean;
}

/** The claim's name. It is IAM's `KEEP_SIGNED_IN_CLAIM`: this package cannot import IAM. */
export const KEEP_SIGNED_IN_CLAIM = 'keep_signed_in';

export interface AccessTokenVerifier {
  verifyAccessToken(token: string): Promise<VerifiedAccessToken>;
  /**
   * Checks the ID token's signature, audience and nonce. With `authenticatedSince` it also needs an
   * `auth_time` claim no earlier than that instant less `AUTH_TIME_SKEW_SECONDS`: the person typed a
   * password for this sign-in, and the provider did not answer from a session it already held.
   * Returns what the product reads from it. A `keep_signed_in` claim that is not a boolean is refused.
   */
  verifyIdToken(
    token: string,
    nonce: string,
    options?: { authenticatedSince?: Date },
  ): Promise<VerifiedIdToken>;
}

interface VerifyOptions {
  issuer: string;
  audience: string;
}

type JoseModule = typeof import('jose');
type JwtVerify = JoseModule['jwtVerify'];
/** A `createRemoteJWKSet` or `createLocalJWKSet` result. Tests pass the local set. */
export type AccessTokenJwks = Parameters<JwtVerify>[1];

/**
 * How far an ID token's `auth_time` may precede the start of the sign-in it answers, for clock
 * differences between IAM and the api. Wide enough that a few seconds of drift never fails every
 * sign-in; narrow enough that only an IAM session made just before the attempt could pass.
 */
export const AUTH_TIME_SKEW_SECONDS = 30;

/** IAM and the test issuer sign with EdDSA. Every other algorithm is rejected. */
const TOKEN_ALGORITHMS = ['EdDSA'] as const;

/** Access tokens must not carry product scope. These names are rejected after the signature check. */
const FORBIDDEN_ACCESS_CLAIMS = [
  'role',
  'roles',
  'permission',
  'permissions',
  'branch',
  'company',
] as const;

/** IAM publishes signing keys at `{issuer}/jwks`. */
export function jwksUrlForIssuer(issuer: string): string {
  const url = new URL(issuer);
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = `${path}/jwks`;
  url.search = '';
  url.hash = '';
  return url.toString();
}

export function createAccessTokenVerifier(options: {
  issuer: string;
  accessAudience: string;
  idTokenAudience: string;
  jwks: AccessTokenJwks;
}): AccessTokenVerifier {
  return createVerifier(options.jwks, options);
}

export async function createRemoteAccessTokenVerifier(options: {
  issuer: string;
  accessAudience: string;
  idTokenAudience: string;
  jwksUri?: string;
}): Promise<AccessTokenVerifier> {
  const { createRemoteJWKSet } = await import('jose');
  const jwks = createRemoteJWKSet(new URL(options.jwksUri ?? jwksUrlForIssuer(options.issuer)));
  return createVerifier(jwks, options);
}

export async function createLocalAccessTokenVerifier(options: {
  issuer: string;
  accessAudience: string;
  idTokenAudience: string;
  jwks: Parameters<JoseModule['createLocalJWKSet']>[0];
}): Promise<AccessTokenVerifier> {
  const { createLocalJWKSet } = await import('jose');
  return createVerifier(createLocalJWKSet(options.jwks), options);
}

function createVerifier(
  jwks: AccessTokenJwks,
  options: { issuer: string; accessAudience: string; idTokenAudience: string },
): AccessTokenVerifier {
  return {
    verifyAccessToken(token: string): Promise<VerifiedAccessToken> {
      return verifyAccess(jwks, token, {
        issuer: options.issuer,
        audience: options.accessAudience,
      });
    },
    verifyIdToken(token, nonce, check): Promise<VerifiedIdToken> {
      return verifyIdentity(
        jwks,
        token,
        nonce,
        { issuer: options.issuer, audience: options.idTokenAudience },
        check?.authenticatedSince,
      );
    },
  };
}

async function verifyAccess(
  jwks: AccessTokenJwks,
  token: string,
  options: VerifyOptions,
): Promise<VerifiedAccessToken> {
  const { jwtVerify } = await import('jose');
  let payload: Awaited<ReturnType<JwtVerify>>['payload'];
  try {
    const verified = await jwtVerify(token, jwks, {
      issuer: options.issuer,
      audience: options.audience,
      algorithms: [...TOKEN_ALGORITHMS],
      clockTolerance: 5,
    });
    payload = verified.payload;
  } catch (error) {
    throw mapJose(error);
  }
  rejectForbiddenClaims(payload);
  if (typeof payload.sub !== 'string' || !isUuid(payload.sub)) {
    throw new AuthError(AuthErrorCode.missingClaims, 'The access token is missing a subject.');
  }
  const tenantId = payload.tenant_id;
  if (typeof tenantId !== 'string' || !isUuid(tenantId)) {
    throw new AuthError(AuthErrorCode.missingClaims, 'The access token is missing a tenant.');
  }
  if (typeof payload.exp !== 'number') {
    throw new AuthError(AuthErrorCode.missingClaims, 'The access token is missing an expiry.');
  }
  const loginId =
    typeof payload.login_id === 'string' && payload.login_id.length > 0 ? payload.login_id : null;
  return {
    subject: payload.sub,
    tenantId,
    loginId,
    expiresAt: new Date(payload.exp * 1000),
  };
}

async function verifyIdentity(
  jwks: AccessTokenJwks,
  token: string,
  nonce: string,
  options: VerifyOptions,
  authenticatedSince?: Date,
): Promise<VerifiedIdToken> {
  const { jwtVerify } = await import('jose');
  let payload: Awaited<ReturnType<JwtVerify>>['payload'];
  try {
    const verified = await jwtVerify(token, jwks, {
      issuer: options.issuer,
      audience: options.audience,
      algorithms: [...TOKEN_ALGORITHMS],
      clockTolerance: 5,
    });
    payload = verified.payload;
  } catch (error) {
    throw mapJose(error);
  }
  if (payload.nonce !== nonce) {
    throw new AuthError(AuthErrorCode.invalidCallback, 'The sign-in callback was rejected.');
  }
  if (authenticatedSince !== undefined) {
    const authTime = payload.auth_time;
    const earliest = Math.floor(authenticatedSince.getTime() / 1000) - AUTH_TIME_SKEW_SECONDS;
    if (typeof authTime !== 'number' || !Number.isFinite(authTime) || authTime < earliest) {
      throw new AuthError(AuthErrorCode.invalidCallback, 'The sign-in callback was rejected.');
    }
  }
  const keep = payload[KEEP_SIGNED_IN_CLAIM];
  if (keep !== undefined && typeof keep !== 'boolean') {
    throw new AuthError(AuthErrorCode.invalidCallback, 'The sign-in callback was rejected.');
  }
  return { keepSignedIn: keep === true };
}

function rejectForbiddenClaims(payload: Awaited<ReturnType<JwtVerify>>['payload']): void {
  for (const claim of FORBIDDEN_ACCESS_CLAIMS) {
    if (payload[claim] !== undefined) {
      throw new AuthError(
        AuthErrorCode.invalidToken,
        'The access token carries a role or scope claim.',
      );
    }
  }
}

function mapJose(error: unknown): AuthError {
  if (error instanceof AuthError) {
    return error;
  }
  return new AuthError(AuthErrorCode.invalidToken, 'The access token was rejected.');
}
