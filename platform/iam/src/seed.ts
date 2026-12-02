import { and, eq } from 'drizzle-orm';
import type { IamEnv } from './env.js';
import { addOrganizationHost } from './host.js';
import { loginKeyOf, provisionLogin, type Iam } from './login.js';
import { login, organization } from './schema.js';

/** Thrown when the first-owner command finds the organisation already has a login. */
export class FirstOwnerExistsError extends Error {
  constructor(readonly slug: string) {
    super(`${slug} already has logins; the first owner is created only once.`);
    this.name = 'FirstOwnerExistsError';
  }
}

export type CustomerLoginInput = {
  orgSlug: string;
  orgName: string;
  hosts: string[];
  loginId: string;
  password: string;
  mustChange: boolean;
  temporaryExpiresAt: Date | null;
  /**
   * `seed`: create the login only when that login id is missing.
   * `first-owner`: refuse when the organisation already has any login.
   */
  mode: 'seed' | 'first-owner';
};

/**
 * Ensures one customer, its hosts, and one login. Shared by the development seed and the
 * one-shot first-owner command.
 */
export async function provisionCustomerLogin(
  iam: Iam,
  input: CustomerLoginInput,
): Promise<{ organizationId: string; createdLogin: boolean }> {
  const existing = await iam.db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.slug, input.orgSlug))
    .limit(1);
  let organizationId = existing[0]?.id;
  if (!organizationId) {
    const ctx = await iam.auth.$context;
    const created = await ctx.adapter.create<{ id: string }>({
      model: 'organization',
      data: { name: input.orgName, slug: input.orgSlug, createdAt: new Date() },
    });
    organizationId = created.id;
  }
  for (const host of input.hosts) {
    await addOrganizationHost(iam.db, organizationId, host);
  }

  if (input.mode === 'first-owner') {
    const anyLogin = await iam.db
      .select({ userId: login.userId })
      .from(login)
      .where(eq(login.organizationId, organizationId))
      .limit(1);
    if (anyLogin.length > 0) {
      throw new FirstOwnerExistsError(input.orgSlug);
    }
  } else {
    const present = await iam.db
      .select({ userId: login.userId })
      .from(login)
      .where(
        and(
          eq(login.organizationId, organizationId),
          eq(login.loginKey, loginKeyOf(input.loginId)),
        ),
      )
      .limit(1);
    if (present.length > 0) {
      return { organizationId, createdLogin: false };
    }
  }

  await provisionLogin(
    iam,
    { organizationId, loginId: input.loginId, name: input.orgName },
    {
      password: input.password,
      mustChange: input.mustChange,
      temporaryExpiresAt: input.temporaryExpiresAt,
    },
  );
  return { organizationId, createdLogin: true };
}

/**
 * Development only: one customer with its host names and one signed-in-ready login.
 * The seeded password is a normal one, not a temporary password, so a developer can
 * sign in at once. A real login gets a temporary password from `createLogin`.
 */
export async function seedDevIdentity(iam: Iam, env: IamEnv): Promise<void> {
  if (env.NODE_ENV !== 'development' || env.seed === null) {
    return;
  }
  const seed = env.seed;
  await provisionCustomerLogin(iam, {
    orgSlug: seed.orgSlug,
    orgName: seed.orgName,
    hosts: seed.hosts,
    loginId: seed.loginId,
    password: seed.password,
    mustChange: false,
    temporaryExpiresAt: null,
    mode: 'seed',
  });
}
