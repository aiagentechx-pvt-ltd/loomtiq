import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { IamAuth } from './auth.js';
import type { IamDatabase } from './db.js';
import { rememberPassword } from './password-history.js';
import { resolvePolicy } from './policy.js';
import { revokeUser } from './revoke-user.js';
import { account, login, organization } from './schema.js';
import { generateTemporaryPassword } from './temporary-password.js';

/** What the in-process calls need: Better Auth and the IAM database it runs on. */
export interface Iam {
  auth: IamAuth;
  db: IamDatabase;
}

export class IdentityError extends Error {
  constructor(
    readonly code:
      | 'login-taken'
      | 'login-invalid'
      | 'organisation-missing'
      | 'user-missing'
      | 'login-in-use'
      | 'identity-check-missing',
    message: string,
  ) {
    super(message);
    this.name = 'IdentityError';
  }
}

/** The desk's record that it checked who is asking, before it issues a password. */
export interface IdentityCheck {
  checkedBy: string;
  method: string;
  checkedAt: Date;
}

export interface TemporaryPassword {
  /** Shown once to the caller. IAM keeps only its hash. */
  temporaryPassword: string;
  expiresAt: Date;
}

const loginIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** The key a login ID is compared by: the employee code, ignoring case. */
export function loginKeyOf(loginId: string): string {
  return loginId.trim().toLowerCase();
}

function assertLoginId(loginId: string): string {
  const trimmed = loginId.trim();
  if (!loginIdPattern.test(trimmed)) {
    throw new IdentityError(
      'login-invalid',
      'The login ID uses letters, digits, dots, hyphens and underscores, up to 64 characters.',
    );
  }
  return trimmed;
}

function assertIdentityCheck(check: IdentityCheck): void {
  const valid =
    check.checkedBy.trim().length > 0 &&
    check.method.trim().length > 0 &&
    check.checkedAt instanceof Date &&
    !Number.isNaN(check.checkedAt.getTime()) &&
    check.checkedAt.getTime() <= Date.now() + 60_000;
  if (!valid) {
    throw new IdentityError(
      'identity-check-missing',
      'A temporary password needs a recorded identity check: who checked, how, and when.',
    );
  }
}

/** Better Auth requires a unique email on every user. The placeholder never leaves IAM and is not an address. */
function placeholderEmail(): string {
  return `${randomUUID()}@login.invalid`;
}

/** Valid for the customer's `password.temporaryHours` (default 24). */
async function newTemporaryPassword(iam: Iam, organizationId: string): Promise<TemporaryPassword> {
  const { values } = await resolvePolicy(iam.db, organizationId, null);
  return {
    temporaryPassword: generateTemporaryPassword(),
    expiresAt: new Date(Date.now() + values.password.temporaryHours * 60 * 60 * 1000),
  };
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth += 1) {
    if ('code' in current && current.code === '23505') {
      return true;
    }
    current = 'cause' in current ? current.cause : null;
  }
  return false;
}

/**
 * In-process login provisioning. Sign-up stays disabled and there is no provisioning
 * HTTP route. The login ID (employee code) is unique within the organisation. A code
 * that already exists is refused: issuing it again would reset a live user's password,
 * so a reset goes through issueTemporaryPassword.
 */
export async function createLogin(
  iam: Iam,
  input: {
    organizationId: string;
    loginId: string;
    name: string;
    identityCheck: IdentityCheck;
  },
): Promise<{ userId: string } & TemporaryPassword> {
  assertIdentityCheck(input.identityCheck);
  const issued = await newTemporaryPassword(iam, input.organizationId);
  const { userId } = await provisionLogin(iam, input, {
    password: issued.temporaryPassword,
    mustChange: true,
    temporaryExpiresAt: issued.expiresAt,
  });
  return { userId, ...issued };
}

/** Creates a user, its login ID, and its membership. Used by createLogin and by the development seed. */
export async function provisionLogin(
  iam: Iam,
  input: { organizationId: string; loginId: string; name: string },
  credential: { password: string; mustChange: boolean; temporaryExpiresAt: Date | null },
): Promise<{ userId: string }> {
  const loginId = assertLoginId(input.loginId);
  const ctx = await iam.auth.$context;
  const orgs = await iam.db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.id, input.organizationId))
    .limit(1);
  if (orgs.length === 0) {
    throw new IdentityError('organisation-missing', 'The organisation does not exist.');
  }
  const taken = await iam.db
    .select({ userId: login.userId })
    .from(login)
    .where(
      and(eq(login.organizationId, input.organizationId), eq(login.loginKey, loginKeyOf(loginId))),
    )
    .limit(1);
  if (taken.length > 0) {
    throw new IdentityError('login-taken', 'This login ID is already in use.');
  }

  const hash = await ctx.password.hash(credential.password);
  const created = await ctx.internalAdapter.createUser(
    { email: placeholderEmail(), name: input.name, emailVerified: true },
    { method: 'email-password' },
  );
  if (!created) {
    throw new Error('Could not create the user');
  }
  try {
    await iam.db.insert(login).values({
      userId: created.id,
      organizationId: input.organizationId,
      loginId,
      loginKey: loginKeyOf(loginId),
      mustChange: credential.mustChange,
      temporaryExpiresAt: credential.temporaryExpiresAt,
    });
    await ctx.internalAdapter.linkAccount({
      userId: created.id,
      providerId: 'credential',
      accountId: created.id,
      password: hash,
    });
    await ctx.adapter.create({
      model: 'member',
      data: {
        organizationId: input.organizationId,
        userId: created.id,
        role: 'member',
        createdAt: new Date(),
      },
    });
  } catch (error) {
    // Removing the user takes its login, account and membership with it (they cascade).
    // Anything left behind would hold the employee code and block a retry.
    await ctx.internalAdapter.deleteUser(created.id);
    if (isUniqueViolation(error)) {
      throw new IdentityError('login-taken', 'This login ID is already in use.');
    }
    throw error;
  }
  return { userId: created.id };
}

/**
 * Issues a new temporary password for an existing login (a reset). It replaces the
 * stored hash, flags the login must-change, and ends the user's sessions and tokens:
 * a reset means the old password cannot be trusted.
 */
export async function issueTemporaryPassword(
  iam: Iam,
  input: { userId: string; identityCheck: IdentityCheck },
): Promise<TemporaryPassword> {
  assertIdentityCheck(input.identityCheck);
  const ctx = await iam.auth.$context;
  const existing = await findLogin(iam.db, input.userId);
  if (!existing) {
    throw new IdentityError('user-missing', 'The sign-in account was not found.');
  }
  const issued = await newTemporaryPassword(iam, existing.organizationId);
  const { values } = await resolvePolicy(iam.db, existing.organizationId, null);
  const hash = await ctx.password.hash(issued.temporaryPassword);
  // Sessions, tokens and pending change tickets go first. If a later step fails, the old
  // password is still the old password, never a working "temporary" one, and nobody stays signed in.
  await revokeUser(iam.auth, input.userId);
  // The flag, the expiry and the hash are written together or not at all.
  await iam.db.transaction(async (tx) => {
    await tx
      .update(login)
      .set({
        mustChange: true,
        temporaryExpiresAt: issued.expiresAt,
        temporaryConsumedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(login.userId, input.userId));
    const [previous] = await tx
      .select({ hash: account.password })
      .from(account)
      .where(and(eq(account.userId, input.userId), eq(account.providerId, 'credential')))
      .for('update');
    const replaced = await tx
      .update(account)
      .set({ password: hash })
      .where(and(eq(account.userId, input.userId), eq(account.providerId, 'credential')))
      .returning({ id: account.id });
    // The password this reset replaces cannot come straight back as the next new one.
    await rememberPassword(tx, {
      userId: input.userId,
      organizationId: existing.organizationId,
      // A login still waiting for its first change holds a temporary password, not a real one to keep.
      hash: existing.mustChange ? null : (previous?.hash ?? null),
      count: values.password.historyCount,
      at: new Date(),
    });
    if (replaced.length === 0) {
      await tx.insert(account).values({
        userId: input.userId,
        providerId: 'credential',
        accountId: input.userId,
        password: hash,
      });
    }
  });
  // A sign-in with the old password between the first revoke and the commit left a session behind.
  await revokeUser(iam.auth, input.userId);
  return issued;
}

/**
 * Removes a login that was created for a user row that could not be saved. Only a login
 * that has never signed in can go: one with a live password is refused.
 */
export async function discardLogin(iam: Iam, userId: string): Promise<void> {
  const current = await findLogin(iam.db, userId);
  if (!current) {
    return;
  }
  if (!current.mustChange || current.temporaryConsumedAt !== null) {
    throw new IdentityError('login-in-use', 'The login has been used and cannot be discarded.');
  }
  const ctx = await iam.auth.$context;
  await ctx.internalAdapter.deleteUser(userId);
}

export async function updateLogin(
  iam: Iam,
  input: { userId: string; name: string },
): Promise<void> {
  const ctx = await iam.auth.$context;
  const current = await ctx.internalAdapter.findUserById(input.userId);
  if (!current) {
    throw new IdentityError('user-missing', 'The sign-in account was not found.');
  }
  await ctx.internalAdapter.updateUser(input.userId, { name: input.name });
}

/** The login row of a user, or null for an identity that has none. */
export async function findLogin(db: IamDatabase, userId: string) {
  const rows = await db.select().from(login).where(eq(login.userId, userId)).limit(1);
  return rows[0] ?? null;
}

/**
 * Ends this person's access at IAM: the login is marked disabled, and their sessions,
 * tokens and pending password-change tickets are revoked. Sign-in then refuses the login
 * after a correct password. Safe to repeat. The mark goes first, so a failed revoke
 * leaves a login that cannot start a new session.
 */
export async function disableLogin(iam: Iam, userId: string): Promise<void> {
  await setDisabled(iam, userId, new Date());
  await revokeUser(iam.auth, userId);
}

/** Lets a disabled login sign in again with its current password. Safe to repeat. */
export async function enableLogin(iam: Iam, userId: string): Promise<void> {
  await setDisabled(iam, userId, null);
}

async function setDisabled(iam: Iam, userId: string, at: Date | null): Promise<void> {
  const updated = await iam.db
    .update(login)
    .set({ disabledAt: at, updatedAt: new Date() })
    .where(eq(login.userId, userId))
    .returning({ userId: login.userId });
  if (updated.length === 0) {
    throw new IdentityError('user-missing', 'The sign-in account was not found.');
  }
}

/** The IAM user of a login in one organisation, by login ID (ignoring case). Null when there is none. */
export async function findLoginUserId(
  iam: Iam,
  input: { organizationId: string; loginId: string },
): Promise<string | null> {
  const rows = await iam.db
    .select({ userId: login.userId })
    .from(login)
    .where(
      and(
        eq(login.organizationId, input.organizationId),
        eq(login.loginKey, loginKeyOf(input.loginId)),
      ),
    )
    .limit(1);
  return rows[0]?.userId ?? null;
}
