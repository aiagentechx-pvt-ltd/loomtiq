import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { EntitlementError } from '@loomtiq/entitlements';
import { type AuditActor } from '@loomtiq/audit';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  accessTokenNeedsRefresh,
  assertAssignmentInScope,
  AuthError,
  AuthErrorCode,
  isUuid,
  openSeal,
  randomUrlToken,
  safeEqual,
  seal,
  createPkce,
  type AccessTokenVerifier,
  type PermissionCatalogue,
  type TokenSet,
} from '@loomtiq/auth';
import {
  assertVerifiedAuth,
  verifiedAuthOnly,
  type ResolvedScope,
  type ScopeAssignment,
  type ScopeResolver,
  type UntrustedRequestScope,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import {
  employeeAccessState,
  findEmployeeSummaryByCode,
  type EmployeeAccessState,
} from '@loomtiq/workforce';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import {
  BRANCH_HEADER,
  unlockSessionSchema,
  type AuthorisedBranch,
  type BranchAccess,
  type Profile,
  type SessionView,
  type UserPreferences,
  type WorkingContext,
} from '@loomtiq/contracts';
import type { BusinessToday } from './business-date';
import { allowedFeaturesIn, catalogueModules } from './module-plan';
import { takeSeat } from './seats';
import {
  activeSupplier,
  supplierCodeOf,
  type SupplierDirectory,
  type SupplierIdentity,
  type SupplierPortal,
} from './suppliers';
import {
  emptyBranchContext,
  type BranchContextReader,
  type BranchNameListReader,
  type BranchNameReader,
} from './working-context';
import { readBranchAccess, sendBranchAccessRequest } from './branch-access';
import { PartyRateLimit } from './party-rate-limit';
import { pendingOrgScopeResolver } from '../domain/resolver';
import {
  assessSession,
  sessionView as buildSessionView,
  type SessionAssessment,
  type SessionPolicy,
} from '../domain/session-state';
import {
  focusOf,
  defaultBranchOf,
  groupByWinningAssignment,
  listBranches,
  selectActive,
  selectRequested,
  toScopeAssignment,
  winningAssignment,
  type AssignmentRow,
} from '../domain/selection';
import { withAccessTransaction } from '../infra/transaction';
import {
  countUsers,
  deleteSettledSession,
  endUnrefreshedSession,
  findRole,
  findRoles,
  findSession,
  findUser,
  lockSession,
  insertUser,
  isUniqueViolation,
  listAssignments,
  permissionKeys,
  recordSignIn,
  saveActive,
  saveLastBranch,
  touchSession,
  updateSession,
  type BranchLabel,
  type SessionRecord,
  type UserRecord,
} from '../infra/repository';
import {
  BootstrapNotNeeded,
  grantBootstrapOwner,
  grantScopeSwitch,
  topUpBootstrapOwner,
} from './grants';
import type { OidcGateway } from './oidc-gateway';
import {
  endTokensAtIam,
  endTokensOf,
  heldRefreshToken,
  type SessionEndDeps,
} from './iam-sign-in-end';
import { IAM_CLEANUP_LIMIT_MS, IAM_REFRESH_LIMIT_MS, iamAnswerWithin } from './iam-time-limit';
import type { IdentityDirectory } from './identity';
import { changeOwnPassword, currentPasswordKey, readPasswordRules } from './password';
import { setOwnDefaultBranch } from './profile';
import { readOwnPreferences, updateOwnPreferences } from './preferences';
import {
  endOtherSessions,
  HEARTBEAT_MIN_GAP_MS,
  otherSessionsOf,
  recordExpiry,
  recordLock,
  recordLogout,
  recordUnlock,
  SESSION_COOKIE_MAX_AGE_MS,
  SessionPolicyReader,
  startSession,
  WEB_CHANNEL,
  type EndOthersInput,
  type SessionSubject,
} from './session-lifecycle';
import { toMenu, type AccessPrincipal, type MenuResponse } from './principal';

export const SESSION_COOKIE = 'lq_session';
export const OIDC_COOKIE = 'loomtiq_oidc';
const SESSION_MAX_AGE_SECONDS = SESSION_COOKIE_MAX_AGE_MS / 1000;
const OIDC_MAX_AGE_SECONDS = 10 * 60;

export interface AccessRuntime {
  databaseUrl: string;
  issuer: string;
  audience: string;
  clientId: string;
  redirectUri: string;
  postLogoutRedirectUri: string;
  webOrigin: string;
  sessionKey: Buffer;
  secureCookies: boolean;
  bootstrapOwner: boolean;
}

export interface AccessDeps {
  db: AppDatabase;
  /** The product the tenant's plan and seats are kept under. The host names it. */
  productKey: string;
  runtime: AccessRuntime;
  catalogue: PermissionCatalogue;
  resolver: ScopeResolver;
  verifier: AccessTokenVerifier;
  oidc: OidcGateway;
  /** Today's business date, for the plan date a seat is judged on. */
  businessToday: BusinessToday;
  /** Names, the business date and the time zone for `GET /auth/context`. Without it those parts are null. */
  branchContext?: BranchContextReader;
  /** Code and name of a branch, for the branch label. */
  branchNames?: BranchNameReader;
  /** Names of several branches in one call, for `GET /auth/branches`. Without it nothing is listed. */
  branchNameList?: BranchNameListReader;
  /** IAM, for the password rules, the change of password, the session policy and the unlock check. */
  identity: IdentityDirectory;
  /** Finds a supplier user's supplier. Without it every supplier user is refused. */
  suppliers?: SupplierDirectory;
  /** The key lists of the supplier portal. Without them a supplier user has no menu. */
  supplierPortal?: SupplierPortal;
  /** The scoring methods in use, for the menu. Without them the menu names none. */
  scoringMethods?: readonly string[];
  /** Says what went wrong where the sign-in carries on regardless. The host sends it to its log. */
  report?: (message: string) => void;
  /** The clock every session time is read from. Tests set it; the default is the system clock. */
  now?: () => Date;
}

const BRANCH_HEADER_NAME = BRANCH_HEADER.toLowerCase();

export interface AccessHttpRequest {
  /** The peer address, for the throttle on a wrong current password. */
  ip?: string;
  method?: string;
  headers: {
    'user-agent'?: string | string[];
    authorization?: string | string[];
    cookie?: string | string[];
    'x-loomtiq-branch'?: string | string[];
  };
  accessPrincipal?: AccessPrincipal;
}

export const ACCESS_DEPS = Symbol('ACCESS_DEPS');

interface OpenSession {
  parsed: { sessionId: string; tenantId: string; userId: string };
  session: SessionRecord;
  user: UserRecord;
  policy: SessionPolicy;
  assessment: SessionAssessment;
  who: SessionSubject;
}

function signedInElsewhere(): AuthError {
  return new AuthError(
    AuthErrorCode.signedInElsewhere,
    'This session ended because you signed in somewhere else.',
  );
}

/** A locked session is `AUTH-011`, a replaced one `AUTH-012`, and any other that ended `AUTH-007`. */
function refuseUnlessActive(assessment: SessionAssessment): void {
  if (assessment.state === 'locked') {
    throw new AuthError(AuthErrorCode.sessionLocked, 'The session is locked. Enter your password.');
  }
  if (assessment.state === 'expired') {
    if (assessment.reason === 'replaced') {
      throw signedInElsewhere();
    }
    throw new AuthError(AuthErrorCode.sessionEnded, 'The sign-in session is no longer valid.');
  }
}

@Injectable()
export class AccessService {
  readonly catalogue: PermissionCatalogue;
  private readonly clock: () => Date;
  private readonly partyLimit: PartyRateLimit;
  private readonly policies: SessionPolicyReader;
  private readonly lifecycle: SessionEndDeps;

  constructor(@Inject(ACCESS_DEPS) private readonly deps: AccessDeps) {
    this.catalogue = deps.catalogue;
    this.clock = deps.now ?? (() => new Date());
    this.partyLimit = new PartyRateLimit(this.clock);
    this.policies = new SessionPolicyReader(deps.identity, this.clock);
    this.lifecycle = {
      db: deps.db,
      catalogue: deps.catalogue,
      resolver: deps.resolver,
      now: this.clock,
      identity: deps.identity,
      refreshTokenOf: (session) => heldRefreshToken(session, deps.runtime.sessionKey),
      ...(deps.report ? { report: deps.report } : {}),
    };
  }

  /** Public for the guard, which refuses a supplier user a key outside this list. Undefined means none. */
  get supplierRouteKeys(): readonly string[] | undefined {
    return this.deps.supplierPortal?.routeKeys;
  }

  /**
   * Counts one request of a supplier user. Returns the seconds to wait (the `Retry-After`) when a
   * limit is passed, else null.
   */
  limitParty(principal: AccessPrincipal, request: AccessHttpRequest): number | null {
    return this.partyLimit.admit({
      userId: principal.userId,
      write: request.method !== 'GET' && request.method !== 'HEAD',
      address: request.ip,
    });
  }

  get webOrigin(): string {
    return this.deps.runtime.webOrigin;
  }

  async beginSignIn(): Promise<{ url: string; cookie: string }> {
    const pkce = createPkce();
    const state = randomUrlToken();
    const nonce = randomUrlToken();
    const url = await this.deps.oidc.authorizationUrl({
      state,
      nonce,
      codeChallenge: pkce.challenge,
    });
    const cookie = writeCookie(
      OIDC_COOKIE,
      seal(
        {
          state,
          nonce,
          verifier: pkce.verifier,
          // Real time, not the session clock: it is compared with the provider's own clock.
          startedAt: Date.now(),
        },
        this.deps.runtime.sessionKey,
      ),
      OIDC_MAX_AGE_SECONDS,
      this.deps.runtime.secureCookies,
    );
    return { url, cookie };
  }

  async completeSignIn(input: {
    oidcCookie: string | undefined;
    code: string | undefined;
    state: string | undefined;
    error: string | undefined;
  }): Promise<{ redirectTo: string; cookies: string[] }> {
    const pending = this.readOidcCookie(input.oidcCookie);
    if (input.error || !input.code || !input.state || !safeEqual(input.state, pending.state)) {
      throw new AuthError(AuthErrorCode.invalidCallback, 'The sign-in callback was rejected.');
    }
    const tokens = await this.deps.oidc.exchangeCode({
      code: input.code,
      codeVerifier: pending.verifier,
    });
    const access = await this.deps.verifier.verifyAccessToken(tokens.accessToken);
    if (!tokens.idToken) {
      throw new AuthError(
        AuthErrorCode.providerFailed,
        'The identity provider token response is invalid.',
      );
    }
    // The code must answer a password typed for this sign-in. IAM keeps its own session for days, and
    // a person could drop the `prompt` from the address and be given a code without one.
    // "Keep me logged in" is ticked on IAM's page, after this redirect, so IAM's ID token for this
    // session is the only source: nothing the browser could have put on the request.
    const identityToken = await this.deps.verifier.verifyIdToken(tokens.idToken, pending.nonce, {
      authenticatedSince: new Date(pending.startedAt),
    });
    if (!access.loginId) {
      throw new AuthError(AuthErrorCode.missingClaims, 'The access token is missing a login ID.');
    }
    const identity = { tenantId: access.tenantId, userId: access.subject };
    const policy = await this.policies.read(access.tenantId);
    // "Keep me logged in" is refused when the customer's policy does not offer it.
    if (identityToken.keepSignedIn && !policy.keepSignedInAllowed) {
      throw new AuthError(
        AuthErrorCode.invalidCallback,
        'Keep me logged in is not allowed for this customer.',
      );
    }
    const principal = await this.establish(
      { ...identity, loginId: access.loginId },
      access.expiresAt,
    );
    const sessionId = uuidv7();
    await startSession(
      this.lifecycle,
      { ...identity, loginId: principal.loginId },
      {
        sessionId,
        refreshTokenSeal: seal(tokens.refreshToken, this.deps.runtime.sessionKey),
        idTokenSeal: seal(tokens.idToken, this.deps.runtime.sessionKey),
        accessExpiresAt: access.expiresAt,
        channel: WEB_CHANNEL,
        keepSignedIn: identityToken.keepSignedIn,
        singleSessionPerChannel: policy.singleSessionPerChannel,
      },
    );
    await this.accessTx(identity, (tx) => recordSignIn(tx, access.subject, this.clock()));
    return {
      redirectTo: this.deps.runtime.webOrigin,
      cookies: [
        writeCookie(
          SESSION_COOKIE,
          seal(
            { sessionId, tenantId: access.tenantId, userId: access.subject },
            this.deps.runtime.sessionKey,
          ),
          SESSION_MAX_AGE_SECONDS,
          this.deps.runtime.secureCookies,
        ),
        clearCookie(OIDC_COOKIE, this.deps.runtime.secureCookies),
      ],
    };
  }

  async signOut(sessionCookie: string | undefined): Promise<{ url: string; cookies: string[] }> {
    const clear = clearCookie(SESSION_COOKIE, this.deps.runtime.secureCookies);
    const fallback = { url: this.deps.runtime.postLogoutRedirectUri, cookies: [clear] };
    if (!sessionCookie) {
      return fallback;
    }
    try {
      const parsed = parseSession(openSeal(sessionCookie, this.deps.runtime.sessionKey));
      const session = await this.accessTx(parsed, (tx) =>
        findSession(tx, parsed.sessionId, parsed.userId),
      );
      if (!session) {
        return fallback;
      }
      if (session.endedAt !== null) {
        // The session ended already. A row that still holds its refresh token stays: the request that
        // ended it, or the session pass, ends that token at IAM.
        await this.accessTx(parsed, (tx) => deleteSettledSession(tx, session.id));
        return fallback;
      }
      const idToken = openedString(openSeal(session.idTokenSeal, this.deps.runtime.sessionKey));
      const user = await this.accessTx(parsed, (tx) => findUser(tx, parsed.userId));
      // A person's sessions go with their user row, so without a user there is nothing left to end.
      if (user) {
        await recordLogout(
          this.lifecycle,
          { tenantId: parsed.tenantId, userId: parsed.userId, loginId: user.employeeCode },
          session,
        ).catch((error: unknown) => {
          // The browser still goes to IAM's end-session page, which ends the session's tokens there.
          this.deps.report?.(
            `The sign-out of user ${parsed.userId} could not be stored, so the session and its refresh token may still be valid: ${messageOf(error)}`,
          );
        });
      }
      return {
        url: await this.providerSignOutUrl(idToken, parsed.userId),
        cookies: [clear],
      };
    } catch (error) {
      if (error instanceof AuthError) {
        throw error;
      }
      return fallback;
    }
  }

  /**
   * Where the browser ends IAM's own session. Without it the person is sent back with an error, so
   * they know that session may still be open.
   */
  private async providerSignOutUrl(idToken: string, userId: string): Promise<string> {
    try {
      return await iamAnswerWithin(this.deps.oidc.endSessionUrl(idToken), IAM_CLEANUP_LIMIT_MS);
    } catch (error) {
      this.deps.report?.(
        `The IAM session of user ${userId} could not be ended at sign-out: ${messageOf(error)}`,
      );
      return `${this.webOrigin}/?error=${AuthErrorCode.providerFailed}`;
    }
  }

  async authenticate(request: AccessHttpRequest): Promise<AccessPrincipal> {
    // The tab's branch. An empty header is no header; anything else must name a branch in scope.
    const named = header(request.headers[BRANCH_HEADER_NAME as 'x-loomtiq-branch'])?.trim();
    const requestedBranchId = named ? named : undefined;
    const authorization = header(request.headers.authorization);
    if (authorization !== undefined) {
      const match = /^Bearer\s+(\S+)$/i.exec(authorization);
      if (!match?.[1]) {
        throw new AuthError(AuthErrorCode.unauthenticated, 'Sign in is required.');
      }
      return this.authenticateBearer(match[1], requestedBranchId);
    }
    return this.authenticateSession(
      readCookie(header(request.headers.cookie), SESSION_COOKIE),
      requestedBranchId,
    );
  }

  /** `GET /auth/context`. The branch is the one this request works in (header, or the default rule). */
  async context(principal: AccessPrincipal): Promise<WorkingContext> {
    const identity = { tenantId: principal.tenantId, userId: principal.userId };
    const user = await this.accessTx(identity, (tx) => findUser(tx, identity.userId));
    if (!user) {
      throw new AuthError(AuthErrorCode.sessionEnded, 'The sign-in session is no longer valid.');
    }
    const branchId = principal.activeBranchId;
    const read = this.deps.branchContext;
    const caller =
      branchId && principal.auth
        ? { db: this.deps.db, auth: principal.auth, resolver: this.deps.resolver }
        : null;
    // The reader returns the branch's own date (rule 4), so a client never works it out from an
    // instant.
    const found = caller && branchId && read ? await read(caller, branchId) : emptyBranchContext;
    return {
      ...found,
      employee: { code: user.employeeCode, name: user.displayName },
      lastSignInAt: user.previousSignInAt?.toISOString() ?? null,
    };
  }

  /**
   * `GET /auth/branches`: the branches the user may work in, by code, each read with
   * the assignment that reaches it. `isDefault` marks the one the default rule resolves.
   */
  async branches(principal: AccessPrincipal): Promise<AuthorisedBranch[]> {
    const identity = { tenantId: principal.tenantId, userId: principal.userId };
    const read = this.deps.branchNameList;
    const user = await this.accessTx(identity, (tx) => findUser(tx, identity.userId));
    if (!user) {
      throw new AuthError(AuthErrorCode.sessionEnded, 'The sign-in session is no longer valid.');
    }
    if (!read) {
      return [];
    }
    const assignments = await this.accessTx(identity, (tx) => listAssignments(tx, identity.userId));
    const scopes = await this.resolveAll(identity, assignments);
    const ids = listBranches(assignments, scopes);
    // The scope reaches inactive branches too (their records stay readable). They are not offered, and
    // never chosen as the default.
    const offered: Omit<AuthorisedBranch, 'isDefault'>[] = [];
    for (const group of groupByWinningAssignment(assignments, scopes, ids)) {
      const auth = verifiedAuthOnly({
        ...identity,
        assignment: toScopeAssignment(group.assignment),
      });
      const names = await read(
        { db: this.deps.db, auth, resolver: this.deps.resolver },
        group.branchIds,
      );
      for (const id of group.branchIds) {
        const name = names.find((found) => found.id === id);
        if (!name) {
          throw new Error(`The branch name reader gave no answer for branch ${id}.`);
        }
        if (name.active) {
          offered.push({ id, code: name.code, name: name.name, division: name.division });
        }
      }
    }
    const defaultId = defaultBranchOf(
      offered.map((branch) => branch.id),
      {
        lastUsed: user.focus.branchId,
        configured: user.defaultBranchId,
        firstSignIn: user.previousSignInAt === null,
      },
    );
    const found: AuthorisedBranch[] = offered.map((branch) => ({
      ...branch,
      isDefault: branch.id === defaultId,
    }));
    return found.sort((left, right) => left.code.localeCompare(right.code));
  }

  /**
   * The code and name of the branch a request is moving into, read with the assignment that reaches
   * it, so the no-branch screen can still name it after it is taken away. A failed
   * read only leaves the name out: it never fails the request.
   */
  private async branchLabel(
    identity: { tenantId: string; userId: string },
    assignment: ScopeAssignment,
    branchId: string,
  ): Promise<BranchLabel | null> {
    const read = this.deps.branchNames;
    if (!read) {
      return null;
    }
    try {
      const auth = verifiedAuthOnly({ ...identity, assignment });
      const found = await read({ db: this.deps.db, auth, resolver: this.deps.resolver }, branchId);
      return { code: found.code, name: found.name };
    } catch {
      return null;
    }
  }

  /** `GET /auth/branch-access`: which no-branch screen the user sees. */
  async branchAccess(principal: AccessPrincipal): Promise<BranchAccess> {
    const branches = await this.branches(principal);
    return readBranchAccess(this.deps, subjectOf(principal), branches);
  }

  /** `POST /auth/branch-access/requests`. Refused for a user who has a branch. */
  async requestBranchAccess(principal: AccessPrincipal, body: unknown): Promise<BranchAccess> {
    const branches = await this.branches(principal);
    return sendBranchAccessRequest(this.deps, subjectOf(principal), branches, body);
  }

  async switchBranch(
    principal: AccessPrincipal,
    branchId: string,
    request?: UntrustedRequestScope,
  ): Promise<MenuResponse> {
    void request;
    if (!isUuid(branchId)) {
      throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside the resolved scope.');
    }
    const identity = { tenantId: principal.tenantId, userId: principal.userId };
    const user = await this.accessTx(identity, (tx) => findUser(tx, identity.userId), { request });
    if (!user) {
      throw new AuthError(AuthErrorCode.sessionEnded, 'The sign-in session is no longer valid.');
    }
    if (!user.active) {
      throw new AuthError(AuthErrorCode.accountInactive, 'This user is inactive.');
    }
    const assignments = await this.accessTx(
      identity,
      (tx) => listAssignments(tx, identity.userId),
      { request },
    );
    const scopes = await this.resolveAll(identity, assignments);
    const winner = winningAssignment(assignments, scopes, branchId);
    if (!winner) {
      throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside the resolved scope.');
    }
    const focus = focusOf(winner, branchId);
    const scope = scopes.get(winner.id);
    if (!scope) {
      throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside the resolved scope.');
    }
    await grantScopeSwitch(this.deps, {
      auth: verifiedAuthOnly(
        {
          tenantId: identity.tenantId,
          userId: identity.userId,
          assignment: toScopeAssignment(winner),
        },
        request,
      ),
      granted: principal.permissions,
      scope,
      loginId: principal.loginId,
      expectedVersion: user.version,
      focus,
      label: await this.branchLabel(identity, toScopeAssignment(winner), branchId),
      request,
    });
    const refreshed = await this.establish(
      { ...identity, loginId: principal.loginId },
      principal.accessExpiresAt,
      request,
    );
    return this.menuOf(refreshed);
  }

  /** `GET /auth/password-rules`. */
  passwordRules(principal: AccessPrincipal) {
    return readPasswordRules(this.deps, principal);
  }

  /**
   * `POST /auth/change-password`. The browser session making the request stays
   * signed in, with its refresh token; the user's other sessions end.
   */
  async changePassword(
    principal: AccessPrincipal,
    body: unknown,
    client: { ip: string; userAgent: string | null },
  ): Promise<void> {
    const sessionId = principal.sessionId ?? null;
    await changeOwnPassword(this.deps, principal, body, {
      sessionId,
      refreshToken: sessionId ? await this.refreshTokenOf(principal, sessionId) : null,
      client,
    });
  }

  /**
   * `GET /auth/profile`: who the user is, their roles and branches, their
   * configured default branch, when they last changed their password and signed in, and how many
   * other sessions `POST /auth/sessions/end-others` would end.
   */
  async profile(principal: AccessPrincipal): Promise<Profile> {
    const identity = { tenantId: principal.tenantId, userId: principal.userId };
    const user = await this.accessTx(identity, (tx) => findUser(tx, identity.userId));
    if (!user) {
      throw new AuthError(AuthErrorCode.sessionEnded, 'The sign-in session is no longer valid.');
    }
    const { employee, roles } = await this.accessTx(identity, async (tx) => {
      const assignments = await listAssignments(tx, identity.userId);
      const roleIds = [...new Set(assignments.map((assignment) => assignment.roleId))];
      return {
        employee: await findEmployeeSummaryByCode(tx, user.employeeCode),
        roles: await findRoles(tx, roleIds),
      };
    });
    const branches = await this.branches(principal);
    const passwordChangedAt = await this.deps.identity.readPasswordChangedAt({
      organizationId: principal.tenantId,
      userId: principal.userId,
    });
    return {
      employee: employee
        ? {
            code: employee.code,
            name: employee.fullName,
            designation: employee.designation,
            workEmail: employee.workEmail,
            status: employee.status === 'active' ? 'active' : 'inactive',
          }
        : null,
      roles: roles
        .map((role) => ({ id: role.id, name: role.name }))
        .sort(
          (left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id),
        ),
      branches: branches.map((branch) => ({ id: branch.id, code: branch.code, name: branch.name })),
      defaultBranchId: user.defaultBranchId,
      passwordChangedAt: passwordChangedAt?.toISOString() ?? null,
      lastSignInAt: user.previousSignInAt?.toISOString() ?? null,
      otherSessions: await this.countOtherSessions(principal),
    };
  }

  /** `PATCH /auth/default-branch`: one of the user's active branches, or null. */
  async setDefaultBranch(principal: AccessPrincipal, body: unknown): Promise<void> {
    const identity = { tenantId: principal.tenantId, userId: principal.userId };
    const user = await this.accessTx(identity, (tx) => findUser(tx, identity.userId));
    if (!user) {
      throw new AuthError(AuthErrorCode.sessionEnded, 'The sign-in session is no longer valid.');
    }
    const offered = (await this.branches(principal)).map((branch) => branch.id);
    await setOwnDefaultBranch(this.deps, principal, user, offered, body);
  }

  /** `GET /auth/preferences`: My Home, Quick access, pinned modules and start page. */
  preferences(principal: AccessPrincipal): Promise<UserPreferences> {
    return readOwnPreferences(this.deps, principal);
  }

  /** `PATCH /auth/preferences`: partial write of the signed-in user's preferences. */
  updatePreferences(principal: AccessPrincipal, body: unknown): Promise<UserPreferences> {
    return updateOwnPreferences(this.deps, principal, body);
  }

  /**
   * `POST /auth/sessions/end-others`. The session that asks stays signed in, with
   * its refresh token; the user's other sessions and refresh tokens end. A bearer request has no
   * session of its own, so every one ends, as a password change does.
   */
  async endOtherSessions(principal: AccessPrincipal): Promise<{ ended: number }> {
    const input = await this.endOthersInput(principal);
    const ended = await endOtherSessions(
      this.lifecycle,
      { tenantId: principal.tenantId, userId: principal.userId, loginId: principal.loginId },
      input,
    );
    return { ended };
  }

  /** What `endOtherSessions` would end now: the same browser sessions and IAM tokens. */
  private async countOtherSessions(principal: AccessPrincipal): Promise<number> {
    const input = await this.endOthersInput(principal);
    const identity = { tenantId: principal.tenantId, userId: principal.userId };
    const found = await this.accessTx(identity, (tx) =>
      otherSessionsOf(tx, identity.userId, input, this.clock()),
    );
    const atIam = await this.deps.identity.countOtherSessions({
      organizationId: principal.tenantId,
      userId: principal.userId,
      keepRefreshToken: input.keepRefreshToken,
      browserRefreshTokens: found.browserRefreshTokens,
    });
    return found.live.length + atIam;
  }

  private async endOthersInput(principal: AccessPrincipal): Promise<EndOthersInput> {
    const keepSessionId = principal.sessionId ?? null;
    return {
      keepSessionId,
      keepRefreshToken: keepSessionId ? await this.refreshTokenOf(principal, keepSessionId) : null,
      policy: await this.policies.read(principal.tenantId),
      refreshTokenOf: (session) => heldRefreshToken(session, this.deps.runtime.sessionKey),
    };
  }

  /** The refresh token the session holds, or null when it cannot be read. */
  private async refreshTokenOf(
    principal: AccessPrincipal,
    sessionId: string,
  ): Promise<string | null> {
    const identity = { tenantId: principal.tenantId, userId: principal.userId };
    try {
      const session = await this.accessTx(identity, (tx) =>
        findSession(tx, sessionId, identity.userId),
      );
      // An ended session may still hold its token, for the session pass to end.
      return session?.endedAt === null
        ? heldRefreshToken(session, this.deps.runtime.sessionKey)
        : null;
    } catch {
      return null;
    }
  }

  menu(principal: AccessPrincipal): MenuResponse {
    return this.menuOf(principal);
  }

  private menuOf(principal: AccessPrincipal): MenuResponse {
    const { catalogue, supplierPortal, scoringMethods } = this.deps;
    const menu = toMenu(principal, catalogue, supplierPortal?.routeKeys);
    return principal.party || !scoringMethods ? menu : { ...menu, scoringMethods };
  }

  private async authenticateBearer(
    token: string,
    requestedBranchId?: string,
  ): Promise<AccessPrincipal> {
    const access = await this.deps.verifier.verifyAccessToken(token);
    if (!access.loginId) {
      throw new AuthError(AuthErrorCode.missingClaims, 'The access token is missing a login ID.');
    }
    return this.establish(
      { tenantId: access.tenantId, userId: access.subject, loginId: access.loginId },
      access.expiresAt,
      undefined,
      requestedBranchId,
    );
  }

  private async authenticateSession(
    sessionCookie: string | undefined,
    requestedBranchId?: string,
  ): Promise<AccessPrincipal> {
    const open = await this.openSession(sessionCookie);
    // The state is judged before anything else is read or any token is refreshed.
    refuseUnlessActive(open.assessment);
    const { parsed, user } = open;
    let expiresAt = open.session.accessExpiresAt;
    if (accessTokenNeedsRefresh(expiresAt, this.clock())) {
      expiresAt = await this.rotate(parsed);
    }
    const principal = await this.establish(
      { tenantId: user.tenantId, userId: user.id, loginId: user.employeeCode },
      expiresAt,
      undefined,
      requestedBranchId,
    );
    return { ...principal, sessionId: parsed.sessionId };
  }

  /**
   * The session behind a cookie, its user and where it stands now. A state change that time has
   * brought (the screen locked, the session ended) is written here, with its audit event, by
   * whichever request notices it first.
   */
  private async openSession(sessionCookie: string | undefined): Promise<OpenSession> {
    if (!sessionCookie) {
      throw new AuthError(AuthErrorCode.unauthenticated, 'Sign in is required.');
    }
    let parsed: { sessionId: string; tenantId: string; userId: string };
    try {
      parsed = parseSession(openSeal(sessionCookie, this.deps.runtime.sessionKey));
    } catch {
      throw new AuthError(AuthErrorCode.unauthenticated, 'Sign in is required.');
    }
    const { session, user } = await this.accessTx(parsed, async (tx) => ({
      session: await findSession(tx, parsed.sessionId, parsed.userId),
      user: await findUser(tx, parsed.userId),
    }));
    if (!session) {
      if (user && !user.active) {
        throw new AuthError(AuthErrorCode.accountInactive, 'This user is inactive.');
      }
      throw new AuthError(AuthErrorCode.sessionEnded, 'The sign-in session is no longer valid.');
    }
    if (!user) {
      throw new AuthError(AuthErrorCode.sessionEnded, 'The sign-in session is no longer valid.');
    }
    const policy = await this.policies.read(parsed.tenantId);
    const assessment = assessSession(session, policy, this.clock());
    const who: SessionSubject = {
      tenantId: parsed.tenantId,
      userId: parsed.userId,
      loginId: user.employeeCode,
    };
    if (assessment.state === 'expired' && assessment.end && assessment.reason !== 'replaced') {
      await recordExpiry(this.lifecycle, who, session, assessment.reason);
    } else if (assessment.state === 'locked' && assessment.lock) {
      await recordLock(this.lifecycle, who, session);
    }
    return { parsed, session, user, policy, assessment, who };
  }

  /** `GET /auth/session`. It answers in every state, and never counts as activity. */
  async sessionView(sessionCookie: string | undefined): Promise<SessionView> {
    const open = await this.openSession(sessionCookie);
    if (open.assessment.state === 'expired' && open.assessment.reason === 'replaced') {
      throw signedInElsewhere();
    }
    return buildSessionView(open.session, open.policy, open.assessment.state);
  }

  /**
   * `POST /auth/session/activity`: a heartbeat. Idle time counts again from now. It
   * reaches here only through the guard, so a locked or ended session was refused before it, and a
   * heartbeat never unlocks anything. A bearer request has no session and nothing to count.
   */
  async activity(principal: AccessPrincipal): Promise<void> {
    if (!principal.sessionId) {
      return;
    }
    const sessionId = principal.sessionId;
    await this.accessTx(principal, (tx) =>
      touchSession(tx, sessionId, this.clock(), HEARTBEAT_MIN_GAP_MS),
    );
  }

  /**
   * `POST /auth/session/unlock`. IAM re-checks the password with the sign-in throttle,
   * so a wrong guess counts like one at the sign-in page. A wrong, throttled or disabled answer is the
   * same `WRITE-001` on `password`; a session that ended is `AUTH-007` (or `AUTH-012`, replaced).
   */
  async unlock(
    sessionCookie: string | undefined,
    body: unknown,
    client: { ip: string; userAgent: string | null },
  ): Promise<MenuResponse> {
    const parsed = unlockSessionSchema.safeParse(body);
    if (!parsed.success) {
      throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
        fields: [{ field: 'password', message: currentPasswordKey }],
      });
    }
    const open = await this.openSession(sessionCookie);
    if (open.assessment.state === 'expired') {
      refuseUnlessActive(open.assessment);
    }
    if (open.assessment.state === 'locked') {
      // An employee Workforce has made inactive is refused before IAM is asked, as every other route does,
      // so they cannot unlock (and leave an audit row) before the exit consumer has run.
      // A supplier user skips Workforce and is judged on its supplier instead.
      if (open.user.userKind === 'supplier') {
        await this.supplierIdentity(open.parsed, open.user);
      } else {
        const workforce = await this.accessTx(open.parsed, (tx) =>
          employeeAccessState(tx, open.user.employeeCode),
        );
        if (!open.user.active || (workforce !== 'active' && workforce !== 'no-master')) {
          throw new AuthError(AuthErrorCode.accountInactive, 'This user is inactive.');
        }
      }
      const checked = await this.deps.identity.checkUnlockPassword({
        organizationId: open.parsed.tenantId,
        userId: open.parsed.userId,
        password: parsed.data.password,
        client,
      });
      if (checked === 'busy') {
        throw new ServiceUnavailableException('Too many password checks are in progress.');
      }
      if (checked === 'wrong') {
        throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
          fields: [{ field: 'password', message: currentPasswordKey }],
        });
      }
      await recordUnlock(this.lifecycle, open.who, open.session, client);
    }
    // The session is judged again: an unlock another request made first is not a failure, and a
    // session that ended meanwhile is refused here.
    return this.menuOf(await this.authenticateSession(sessionCookie));
  }

  private async rotate(parsed: {
    sessionId: string;
    tenantId: string;
    userId: string;
  }): Promise<Date> {
    const result = await this.accessTx(parsed, async (tx) => {
      const locked = await lockSession(tx, parsed.sessionId, parsed.userId);
      if (!locked || locked.endedAt !== null) {
        return { status: 'missing' as const };
      }
      if (!accessTokenNeedsRefresh(locked.accessExpiresAt, this.clock())) {
        return { status: 'current' as const, expiresAt: locked.accessExpiresAt };
      }
      return this.refreshLocked(tx, locked);
    });
    if (result.status === 'missing') {
      throw new AuthError(AuthErrorCode.sessionEnded, 'The sign-in session is no longer valid.');
    }
    if (result.status === 'failed') {
      // After the commit, so the row is not locked while IAM answers.
      await endTokensOf(this.lifecycle, parsed, {
        sessions: [result.session],
        otherRefreshTokens: result.newRefreshToken === null ? [] : [result.newRefreshToken],
        reason: 'refresh-failed',
      });
      throw result.error;
    }
    return result.expiresAt;
  }

  /**
   * Refreshes the tokens of a locked session. When IAM's refresh or the check of its new token fails,
   * a timeout included, the session ends: IAM may have used up the old token already.
   */
  private async refreshLocked(tx: AppDatabase, locked: SessionRecord) {
    const key = this.deps.runtime.sessionKey;
    const refreshToken = openedString(openSeal(locked.refreshTokenSeal, key));
    const previousIdToken = openedString(openSeal(locked.idTokenSeal, key));
    const answer = this.deps.oidc.refresh(refreshToken);
    let tokens: TokenSet | null = null;
    let accessExpiresAt: Date;
    try {
      tokens = await iamAnswerWithin(answer, IAM_REFRESH_LIMIT_MS);
      accessExpiresAt = await iamAnswerWithin(
        this.ownAccessExpiry(tokens.accessToken, locked),
        IAM_REFRESH_LIMIT_MS,
      );
    } catch (error) {
      if (tokens === null) {
        this.endLateAnswer(answer, locked);
      }
      return this.endUnrefreshed(tx, locked, {
        error,
        newRefreshToken: tokens?.refreshToken ?? null,
      });
    }
    await updateSession(tx, locked, {
      refreshTokenSeal: seal(tokens.refreshToken, key),
      idTokenSeal: seal(tokens.idToken ?? previousIdToken, key),
      accessExpiresAt,
    });
    return { status: 'rotated' as const, expiresAt: accessExpiresAt };
  }

  /** Ends the token of a refresh that answers after its session was given up. Nobody waits for it. */
  private endLateAnswer(answer: Promise<TokenSet>, session: SessionRecord): void {
    void answer.then(
      ({ refreshToken }) =>
        endTokensAtIam(this.lifecycle, session, {
          refreshTokens: [refreshToken],
          reason: 'refresh-failed',
        }),
      () => {
        // The refresh failed, which the person's request has already been told: there is no token.
      },
    );
  }

  /** When the access token ends, once it is known to be this person's. */
  private async ownAccessExpiry(accessToken: string, session: SessionRecord): Promise<Date> {
    const access = await this.deps.verifier.verifyAccessToken(accessToken);
    if (access.subject !== session.userId || access.tenantId !== session.tenantId) {
      throw new AuthError(
        AuthErrorCode.foreignTenant,
        'The token is for a different organisation.',
      );
    }
    return access.expiresAt;
  }

  /**
   * Ends a session whose refresh failed. The row keeps the newest token there is, so that the
   * session pass can still end it when IAM does not answer now.
   */
  private async endUnrefreshed(
    tx: AppDatabase,
    locked: SessionRecord,
    failure: { error: unknown; newRefreshToken: string | null },
  ) {
    const { error, newRefreshToken } = failure;
    await endUnrefreshedSession(tx, locked.id, {
      refreshTokenSeal:
        newRefreshToken === null
          ? locked.refreshTokenSeal
          : seal(newRefreshToken, this.deps.runtime.sessionKey),
      at: this.clock(),
    });
    return {
      status: 'failed' as const,
      session: locked,
      newRefreshToken,
      error:
        error instanceof AuthError
          ? error
          : new AuthError(AuthErrorCode.sessionEnded, 'The sign-in session is no longer valid.'),
    };
  }

  private async establish(
    identity: { tenantId: string; userId: string; loginId: string },
    accessExpiresAt: Date | null,
    request?: UntrustedRequestScope,
    requestedBranchId?: string,
  ): Promise<AccessPrincipal> {
    const { user, workforce } = await this.readOrCreateUser(identity, request);
    if (!user.active) {
      throw new AuthError(AuthErrorCode.accountInactive, 'This user is inactive.');
    }
    let party: SupplierIdentity | null = null;
    if (user.userKind === 'supplier') {
      // A supplier user skips Workforce: it is judged on its supplier, and refused when that check fails.
      party = await this.supplierIdentity(identity, user, request);
    } else if (workforce !== 'active' && workforce !== 'no-master') {
      // An employee Workforce has made inactive is refused now, without waiting for the exit consumer.
      // The error is the one an administrator's deactivation gives, so it does not say who blocked.
      throw new AuthError(AuthErrorCode.accountInactive, 'This user is inactive.');
    }
    let assignments = await this.accessTx(identity, (tx) => listAssignments(tx, identity.userId), {
      request,
    });
    if (
      this.deps.runtime.bootstrapOwner &&
      assignments.length === 0 &&
      (await this.accessTx(identity, (tx) => countUsers(tx), { request })) === 1
    ) {
      try {
        await grantBootstrapOwner(this.deps, identity, request);
      } catch (error) {
        if (!(error instanceof BootstrapNotNeeded)) {
          throw error;
        }
      }
      assignments = await this.accessTx(identity, (tx) => listAssignments(tx, identity.userId), {
        request,
      });
    }
    await topUpBootstrapOwner(this.deps, identity, assignments, request);
    const scopes = await this.resolveAll(identity, assignments);
    // A named branch is this request's own: it picks the assignment and is never read from stored
    // state, so two tabs on different branches do not disturb each other.
    const selected =
      requestedBranchId === undefined
        ? selectActive(user.focus, assignments, scopes, user.defaultBranchId)
        : selectRequested(user.focus, assignments, scopes, requestedBranchId);
    if (!selected) {
      throw new AuthError(AuthErrorCode.outsideScope, 'The branch is outside the resolved scope.');
    }
    const assignment = selected.assignment ? toScopeAssignment(selected.assignment) : undefined;
    if (selected.changed) {
      // The last branch used becomes the next default. A tab's branch is recorded without a version bump.
      // On a first sign-in the default rule's own pick is not a branch the user worked in, so
      // it is not kept as their last branch; a branch the tab names is.
      const recordLast = requestedBranchId !== undefined || user.previousSignInAt !== null;
      const branchId = selected.focus.branchId;
      const label =
        recordLast && branchId && assignment
          ? await this.branchLabel(identity, assignment, branchId)
          : null;
      await this.accessTx(
        identity,
        (tx) =>
          requestedBranchId === undefined
            ? saveActive(tx, user, selected.focus, label, recordLast)
            : saveLastBranch(tx, user.id, selected.focus, label),
        { request, assignment },
      );
    }
    const roleId = selected.roleId;
    const { granted, features } = await this.accessTx(
      identity,
      async (tx) => {
        const activeRole = roleId ? await findRole(tx, roleId) : null;
        return {
          granted:
            activeRole?.active === true
              ? await permissionKeys(tx, activeRole.id)
              : new Set<string>(),
          features: await allowedFeaturesIn(
            tx,
            this.deps.productKey,
            catalogueModules(this.deps.catalogue).keys(),
          ),
        };
      },
      { request, assignment },
    );
    const permissions = new Set([...granted].filter((key) => this.deps.catalogue.has(key)));
    const auth = assignment
      ? verifiedAuthOnly(
          { tenantId: identity.tenantId, userId: identity.userId, assignment },
          request,
        )
      : null;
    const scope = selected.assignment ? (scopes.get(selected.assignment.id) ?? null) : null;
    if (auth && scope) {
      assertAssignmentInScope(auth, scope);
    }
    return {
      tenantId: identity.tenantId,
      userId: identity.userId,
      loginId: user.employeeCode,
      displayName: user.displayName,
      auth,
      scope,
      permissions,
      branches: listBranches(assignments, scopes),
      activeBranchId: selected.activeBranchId,
      accessExpiresAt,
      features,
      party,
    };
  }

  /**
   * The supplier of a supplier user, read on every request. Refused with AUTH-010, like a deactivation,
   * unless the port is wired, the supplier is found and active, and the plan holds the portals
   * feature. Anything missing refuses: it never lets a supplier user through as staff.
   */
  private async supplierIdentity(
    identity: { tenantId: string; userId: string },
    user: UserRecord,
    request?: UntrustedRequestScope,
  ): Promise<SupplierIdentity> {
    const found = user.active
      ? await this.accessTx(identity, (tx) => activeSupplier(tx, this.deps, user), { request })
      : null;
    if (!found) {
      throw new AuthError(AuthErrorCode.accountInactive, 'This user is inactive.');
    }
    return { id: found.id, code: found.code, name: found.name };
  }

  /**
   * The user, and what Workforce says about the sign-in code, read in the same transaction.
   * A user whose code names an inactive employee, or names no employee in a tenant that
   * has employees, is refused by the caller. A tenant with no employee master at all is
   * not: its users (development users, users made before Workforce existed) have no employee row
   * to check. It is one indexed lookup.
   */
  private async readOrCreateUser(
    identity: { tenantId: string; userId: string; loginId: string },
    request?: UntrustedRequestScope,
  ): Promise<{ user: UserRecord; workforce: EmployeeAccessState | null }> {
    const withHr = async (tx: AppDatabase, found: UserRecord | null) =>
      found
        ? {
            user: found,
            workforce:
              found.userKind === 'supplier'
                ? null
                : await employeeAccessState(tx, found.employeeCode),
          }
        : null;
    const existing = await this.accessTx(
      identity,
      async (tx) => withHr(tx, await findUser(tx, identity.userId)),
      { request },
    );
    if (existing) {
      if (existing.user.tenantId !== identity.tenantId) {
        throw new AuthError(
          AuthErrorCode.foreignTenant,
          'The token is for a different organisation.',
        );
      }
      return existing;
    }
    // A login that starts with a supplier's code never makes a user here: the invitation does (ADR-0031 D4).
    await this.refuseSupplierLogin(identity, request);
    // A person who first signs in takes a seat like any other new user. When the plan has none
    // left, the user is made inactive and refused, so nobody gets a login past the limit.
    const today = await this.deps.businessToday(
      {
        db: this.deps.db,
        auth: verifiedAuthOnly({
          tenantId: identity.tenantId,
          userId: identity.userId,
          assignment: { level: 'corporate' },
        }),
        resolver: this.deps.resolver,
      },
      null,
    );
    try {
      const created = await this.accessTx(
        identity,
        async (tx) => {
          const row = await insertUser(tx, identity);
          await takeSeat(tx, { productKey: this.deps.productKey, userId: row.id, today });
          return withHr(tx, row);
        },
        {
          request,
          actor: { type: 'user', id: identity.userId, label: identity.loginId },
        },
      );
      if (!created) {
        throw new Error('The user row was not visible after insert.');
      }
      return created;
    } catch (error) {
      if (error instanceof EntitlementError) {
        await this.accessTx(identity, (tx) => insertUser(tx, { ...identity, active: false }), {
          request,
        });
        throw new AuthError(AuthErrorCode.accountInactive, 'This user is inactive.');
      }
      if (!isUniqueViolation(error)) {
        throw error;
      }
      const raced = await this.accessTx(
        identity,
        async (tx) => withHr(tx, await findUser(tx, identity.userId)),
        { request },
      );
      if (!raced) {
        throw new AuthError(
          AuthErrorCode.foreignTenant,
          'The token is for a different organisation.',
        );
      }
      return raced;
    }
  }

  private async refuseSupplierLogin(
    identity: { tenantId: string; userId: string; loginId: string },
    request?: UntrustedRequestScope,
  ): Promise<void> {
    const code = supplierCodeOf(identity.loginId);
    const suppliers = this.deps.suppliers;
    if (code === null || !suppliers) {
      return;
    }
    const supplier = await this.accessTx(identity, (tx) => suppliers.supplierByCode(tx, code), {
      request,
    });
    if (supplier) {
      throw new AuthError(AuthErrorCode.accountInactive, 'This user is inactive.');
    }
  }

  private async resolveAll(
    identity: { tenantId: string; userId: string },
    assignments: readonly AssignmentRow[],
  ): Promise<Map<string, ResolvedScope>> {
    const scopes = new Map<string, ResolvedScope>();
    for (const assignment of assignments) {
      const auth: VerifiedAuthContext = verifiedAuthOnly({
        tenantId: identity.tenantId,
        userId: identity.userId,
        assignment: toScopeAssignment(assignment),
      });
      assertVerifiedAuth(auth);
      scopes.set(assignment.id, await this.deps.resolver.resolve(auth));
    }
    return scopes;
  }

  private accessTx<T>(
    identity: { tenantId: string; userId: string },
    run: (tx: AppDatabase) => Promise<T>,
    options?: {
      request?: UntrustedRequestScope;
      assignment?: ScopeAssignment;
      actor?: AuditActor;
    },
  ): Promise<T> {
    return withAccessTransaction(this.deps.db, identity, this.deps.resolver, run, options);
  }

  private readOidcCookie(value: string | undefined): {
    state: string;
    nonce: string;
    verifier: string;
    startedAt: number;
  } {
    if (!value) {
      throw new AuthError(AuthErrorCode.invalidCallback, 'The sign-in attempt has expired.');
    }
    try {
      const opened = openSeal(value, this.deps.runtime.sessionKey);
      if (
        !isRecord(opened) ||
        typeof opened.state !== 'string' ||
        typeof opened.nonce !== 'string' ||
        typeof opened.verifier !== 'string' ||
        typeof opened.startedAt !== 'number'
      ) {
        throw new Error('oidc cookie');
      }
      return {
        state: opened.state,
        nonce: opened.nonce,
        verifier: opened.verifier,
        startedAt: opened.startedAt,
      };
    } catch (error) {
      if (error instanceof AuthError) {
        throw error;
      }
      throw new AuthError(AuthErrorCode.invalidCallback, 'The sign-in attempt has expired.');
    }
  }
}

export function createAccessDeps(
  deps: Omit<AccessDeps, 'resolver'> & { resolver?: ScopeResolver },
): AccessDeps {
  return {
    ...deps,
    resolver: deps.resolver ?? pendingOrgScopeResolver,
  };
}

function header(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseSession(value: unknown): { sessionId: string; tenantId: string; userId: string } {
  if (
    !isRecord(value) ||
    typeof value.sessionId !== 'string' ||
    typeof value.tenantId !== 'string' ||
    typeof value.userId !== 'string' ||
    !isUuid(value.sessionId) ||
    !isUuid(value.tenantId) ||
    !isUuid(value.userId)
  ) {
    throw new Error('session cookie');
  }
  return { sessionId: value.sessionId, tenantId: value.tenantId, userId: value.userId };
}

function openedString(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new AuthError(AuthErrorCode.sessionEnded, 'The sign-in session is no longer valid.');
  }
  return value;
}

export function readCookie(headerValue: string | undefined, name: string): string | undefined {
  if (!headerValue) {
    return undefined;
  }
  for (const part of headerValue.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) {
      continue;
    }
    if (part.slice(0, separator).trim() === name) {
      return decodeURIComponent(part.slice(separator + 1).trim());
    }
  }
  return undefined;
}

export function writeCookie(name: string, value: string, maxAge: number, secure: boolean): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function clearCookie(name: string, secure: boolean): string {
  return writeCookie(name, '', 0, secure);
}

function subjectOf(principal: AccessPrincipal) {
  return { tenantId: principal.tenantId, userId: principal.userId, loginId: principal.loginId };
}
