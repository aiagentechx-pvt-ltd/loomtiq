import { oauthProvider } from '@better-auth/oauth-provider';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { jwt } from 'better-auth/plugins';
import { organization } from 'better-auth/plugins/organization';
import { eq } from 'drizzle-orm';
import { KEEP_SIGNED_IN_CLAIM, singleTenantId, tenantClaims } from './claims.js';
import { CLIENT_ADDRESS_HEADER } from './client-address.js';
import { employeeCodeLogin } from './employee-code-login.js';
import { ACCESS_TOKEN_LIFETIME_SECONDS, floorSessionLimits } from './floor-session-limits.js';
import { floorSignIn } from './floor-sign-in.js';
import type { Iam } from './login.js';
import { libraryLogger } from './library-log.js';
import { hashPassword, verifyPassword } from './password-hash.js';
import { PASSWORD_POLICY } from './password-policy.js';
import { providerRequestLimit } from './provider-request-limit.js';
import type { IamDatabase } from './db.js';
import type { IamEnv } from './env.js';
import {
  NATIVE_REFRESH_REUSE_SECONDS,
  NO_REFRESH_REUSE_SECONDS,
  refreshGraceHook,
} from './refresh-grace.js';
import { endSessions, hasUnexpiredRefreshToken } from './revoke-user.js';
import { iamTables, login, member, session } from './schema.js';
import { endsItsTokens } from './session-end.js';

// No email scope: the email Better Auth holds is a placeholder and must not leave IAM.
const scopes = ['openid', 'offline_access'] as const;

const claimsSupported = [
  'sub',
  'iss',
  'aud',
  'exp',
  'iat',
  'sid',
  'scope',
  'azp',
  'tenant_id',
  'login_id',
  KEEP_SIGNED_IN_CLAIM,
] as const;

async function tenantIdForUser(db: IamDatabase, userId: string): Promise<string> {
  const rows = await db
    .select({ organizationId: member.organizationId })
    .from(member)
    .where(eq(member.userId, userId));
  return singleTenantId(rows.map((row) => row.organizationId));
}

async function loginIdForUser(db: IamDatabase, userId: string): Promise<string> {
  const rows = await db
    .select({ loginId: login.loginId })
    .from(login)
    .where(eq(login.userId, userId))
    .limit(1);
  const loginId = rows[0]?.loginId;
  if (!loginId) {
    // A response body, not only a server log, so the developer sees what to do.
    throw APIError.from('INTERNAL_SERVER_ERROR', {
      code: 'LOGIN_ID_MISSING',
      message: `IAM user ${userId} has no login ID. Development users made before employee-code sign-in must be re-created: drop the IAM database or re-seed it (see platform/iam/README.md).`,
    });
  }
  return loginId;
}

function trustedClientIds(env: IamEnv): Set<string> {
  const clientIds = new Set<string>([env.IAM_WEB_CLIENT_ID]);
  if (env.nativeClient) {
    clientIds.add(env.nativeClient.clientId);
  }
  return clientIds;
}

interface RefreshReuse {
  seconds: number;
  /** Runs before every endpoint. */
  before?: ReturnType<typeof refreshGraceHook>;
  /** Left out for the strict provider: the library's limits (on in production) and `providerRequestLimit`. When set, neither counts. */
  rateLimit?: { enabled: false };
}

interface ProviderSettings extends RefreshReuse {
  /** What the floor sign-in checks credentials with: the strict provider and its database. */
  iam: () => Iam;
}

function buildAuth(db: IamDatabase, env: IamEnv, settings: ProviderSettings) {
  return betterAuth({
    appName: 'iam',
    baseURL: env.IAM_BASE_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: env.IAM_TRUSTED_ORIGINS,
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: iamTables,
      transaction: true,
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: PASSWORD_POLICY.minLength,
      // Salted scrypt at the current cost; a hash from the old cost still verifies and is replaced at the next sign-in.
      password: { hash: hashPassword, verify: verifyPassword },
    },
    // Sign-in by email would skip the host scoping and the forced password change.
    // Each of these would set or check a password around the policy, history, throttle, audit and session checks.
    disabledPaths: [
      '/token',
      '/sign-in/email',
      '/change-password',
      '/set-password',
      '/reset-password',
      '/request-password-reset',
      '/verify-password',
    ],
    session: {
      additionalFields: {
        // Set by the sign-in endpoints from the checkbox; a client cannot send it to Better Auth's own routes.
        keepSignedIn: { type: 'boolean', defaultValue: false, input: false },
        // Set by the floor sign-in from the device's own credential; never from a request body.
        deviceId: { type: 'string', required: false, input: false },
      },
    },
    logger: libraryLogger,
    // Unexpected errors go to `answerAuthRequest`: the library would log them whole, with the values of a query.
    onAPIError: { throw: true },
    rateLimit: settings.rateLimit,
    hooks: { before: settings.before },
    databaseHooks: {
      session: {
        delete: {
          // The provider keeps `offline_access` refresh tokens when their session goes, and the
          // foreign key only clears their link, so ending a session has to delete them here. The
          // session goes in the same transaction, so no token can be stored in between; Better Auth
          // then finds no session to delete.
          before: async (deleted, context) => {
            const now = new Date();
            if (endsItsTokens(deleted, context?.path, now)) {
              await endSessions(db, [deleted.id]);
              return undefined;
            }
            // False keeps the expired session: without its row a revoke has nothing to lock, and
            // could miss a token that is being stored.
            return (await hasUnexpiredRefreshToken(db, deleted.id, now)) ? false : undefined;
          },
        },
      },
    },
    advanced: {
      // Set by the server on every request (`createHttpServer`); never `X-Forwarded-For`.
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] },
      database: {
        generateId: 'uuid',
      },
    },
    plugins: [
      employeeCodeLogin(db, {
        trustedProxyHops: env.IAM_TRUSTED_PROXY_HOPS,
        secureCookies: env.IAM_BASE_URL.startsWith('https:'),
      }),
      // Without a native client there is nothing for a floor device to sign in to: the route is absent (404).
      ...(env.nativeClient
        ? [
            floorSignIn(db, {
              iam: settings.iam,
              nativeClientId: env.nativeClient.clientId,
              trustedProxyHops: env.IAM_TRUSTED_PROXY_HOPS,
            }),
          ]
        : []),
      floorSessionLimits(db),
      jwt(),
      organization({
        allowUserToCreateOrganization: false,
      }),
      // Before the provider, whose own limits it replaces. A second provider counts nothing: the strict one has.
      ...(settings.rateLimit
        ? []
        : [providerRequestLimit({ trustedProxyHops: env.IAM_TRUSTED_PROXY_HOPS })]),
      oauthProvider({
        loginPage: '/sign-in',
        consentPage: '/sign-in',
        scopes: [...scopes],
        // Also the lifetime of the signed sign-in query, which the password-change step reuses.
        codeExpiresIn: PASSWORD_POLICY.changeTicketTtlMs / 1000,
        accessTokenExpiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
        refreshTokenExpiresIn: 30 * 24 * 60 * 60,
        refreshTokenReuseInterval: settings.seconds,
        generateClientId: () => env.IAM_WEB_CLIENT_ID,
        resources: [
          {
            identifier: env.IAM_API_AUDIENCE,
            name: `${env.IAM_DISPLAY_NAME} api`,
            allowedScopes: [...scopes],
          },
        ],
        cachedTrustedClients: trustedClientIds(env),
        advertisedMetadata: {
          scopes_supported: [...scopes],
          claims_supported: [...claimsSupported],
        },
        extensions: [
          {
            claims: {
              // The ID token of this sign-in says whether the person ticked "Keep me logged in".
              // `customIdTokenClaims` is not given the session; this hook is.
              idToken: async ({ sessionId }) => {
                if (!sessionId) {
                  return { [KEEP_SIGNED_IN_CLAIM]: false };
                }
                const rows = await db
                  .select({ keepSignedIn: session.keepSignedIn })
                  .from(session)
                  .where(eq(session.id, sessionId))
                  .limit(1);
                return { [KEEP_SIGNED_IN_CLAIM]: rows[0]?.keepSignedIn === true };
              },
            },
          },
        ],
        customIdTokenClaims: async ({ user }) => {
          const tenantId = await tenantIdForUser(db, user.id);
          return tenantClaims(tenantId);
        },
        customAccessTokenClaims: async ({ user }) => {
          if (!user) {
            throw new Error('Access token requires a user');
          }
          const tenantId = await tenantIdForUser(db, user.id);
          return { ...tenantClaims(tenantId), login_id: await loginIdForUser(db, user.id) };
        },
        customUserInfoClaims: async ({ user }) => {
          const tenantId = await tenantIdForUser(db, user.id);
          return tenantClaims(tenantId);
        },
      }),
    ],
  });
}

/**
 * The provider has one reuse interval for all clients, so there are two providers on the same
 * database, secret and settings. Every request goes to the strict one; its hook hands over only the
 * refreshes of tokens that belong to the native client.
 */
export function createAuth(db: IamDatabase, env: IamEnv) {
  let reusing: ReturnType<typeof buildAuth> | undefined;
  // Called per request, once `strict` exists.
  const iam = (): Iam => ({ auth: strict, db });
  const strict = buildAuth(db, env, {
    seconds: NO_REFRESH_REUSE_SECONDS,
    before: refreshGraceHook({
      db,
      nativeClientId: env.nativeClient?.clientId,
      answerWithReuse: (request) => {
        // Made at the first use: a process that only calls IAM functions never needs it.
        reusing ??= buildAuth(db, env, {
          seconds: NATIVE_REFRESH_REUSE_SECONDS,
          // The strict provider has counted the request already.
          rateLimit: { enabled: false },
          iam,
        });
        return reusing.handler(request);
      },
    }),
    iam,
  });
  return strict;
}

export type IamAuth = ReturnType<typeof createAuth>;
