import {
  acknowledgeSignInEvents,
  changePassword,
  checkUnlockPassword,
  countOtherSessions,
  createAuth,
  createDatabase,
  DEFAULT_POOL_SETTINGS,
  createLogin,
  createNotice,
  disableLogin,
  discardLogin,
  enableLogin,
  endOtherSessions,
  endSignIns,
  findLoginUserId,
  IdentityError,
  issueTemporaryPassword,
  listNotices,
  listOrganizationIds,
  NoticeError,
  passwordChangedAt,
  PasswordChangeError,
  PolicyError,
  readNotice,
  resolvePolicy,
  revokeUser,
  saveNotice,
  savePolicyLevel,
  takeSignInEvents,
  updateLogin,
  type Iam,
  type IamEnv,
  type PolicyLevel,
  type ResolvedPolicy,
} from '@loomtiq/iam';
import {
  IdentityDirectoryError,
  PasswordChangeRefusedError,
  type FloorDirectory,
  type IdentityDirectory,
  type PolicyLevelData,
} from '@loomtiq/access';
import type { Pool } from 'pg';
import type { AppEnv } from '../env';
import { createFloorDirectory, iamFloorOperations } from './floor-directory';

/** Opens IAM only for in-process login changes. The product database stays separate. */
export function openIamDirectory(env: AppEnv): {
  directory: IdentityDirectory;
  /** Floor devices, badges and PINs, over the same IAM database. */
  floor: FloorDirectory;
  pool: Pool;
  /** Every tenant id. A tenant is an IAM organisation: the product tables hide other tenants' rows. */
  tenantIds: () => Promise<string[]>;
} {
  const { pool, db } = createDatabase(env.IAM_DATABASE_URL);
  const iam: Iam = { auth: createAuth(db, iamEnv(env)), db };
  return {
    pool,
    floor: createFloorDirectory(iamFloorOperations(iam)),
    tenantIds: () => listOrganizationIds(iam.db),
    directory: {
      async createLogin(input) {
        try {
          return await createLogin(iam, input);
        } catch (error) {
          throw asDirectoryError(error);
        }
      },
      async issueTemporaryPassword(input) {
        try {
          return await issueTemporaryPassword(iam, input);
        } catch (error) {
          throw asDirectoryError(error);
        }
      },
      async updateLogin(input) {
        try {
          await updateLogin(iam, input);
        } catch (error) {
          throw asDirectoryError(error);
        }
      },
      async discardLogin(userId) {
        try {
          await discardLogin(iam, userId);
        } catch (error) {
          throw asDirectoryError(error);
        }
      },
      revokeSessions(userId) {
        return revokeUser(iam.auth, userId);
      },
      async disableLogin(userId) {
        try {
          await disableLogin(iam, userId);
        } catch (error) {
          throw asDirectoryError(error);
        }
      },
      async enableLogin(userId) {
        try {
          await enableLogin(iam, userId);
        } catch (error) {
          throw asDirectoryError(error);
        }
      },
      findLoginUserId(input) {
        return findLoginUserId(iam, input);
      },
      async readPolicy(input) {
        try {
          const effective = await resolvePolicy(iam.db, input.organizationId, input.application);
          return policyData(effective.level, effective.resolved);
        } catch (error) {
          throw asDirectoryError(error);
        }
      },
      async listNotices(input) {
        try {
          return await listNotices(iam.db, input.organizationId, input.state);
        } catch (error) {
          throw asDirectoryError(error);
        }
      },
      async readNotice(input) {
        try {
          return await readNotice(iam.db, input.organizationId, input.id);
        } catch (error) {
          throw asDirectoryError(error);
        }
      },
      async createNotice(input) {
        try {
          return await createNotice(iam.db, input);
        } catch (error) {
          throw asDirectoryError(error);
        }
      },
      async saveNotice(input) {
        try {
          return await saveNotice(iam.db, input);
        } catch (error) {
          throw asDirectoryError(error);
        }
      },
      async savePolicy(input) {
        try {
          const saved = await savePolicyLevel(iam.db, input);
          if (saved === 'conflict') {
            return saved;
          }
          const effective = await resolvePolicy(iam.db, input.organizationId, input.application);
          return policyData(saved, effective.resolved);
        } catch (error) {
          throw asDirectoryError(error);
        }
      },
      async changePassword(input) {
        try {
          await changePassword(iam, input);
        } catch (error) {
          if (error instanceof PasswordChangeError) {
            if (error.code === 'user-missing') {
              throw new IdentityDirectoryError('user', error.message);
            }
            throw new PasswordChangeRefusedError(
              error.code,
              error.message,
              error.issues.map((item) => ({ rule: item.issue, message: item.message })),
            );
          }
          throw asDirectoryError(error);
        }
      },
      checkUnlockPassword(input) {
        return checkUnlockPassword(iam, input);
      },
      readPasswordChangedAt(input) {
        return passwordChangedAt(iam.db, input);
      },
      countOtherSessions(input) {
        return countOtherSessions(iam, input);
      },
      endOtherSessions(input) {
        return endOtherSessions(iam, input);
      },
      endSignIns(input) {
        return endSignIns(iam, input);
      },
      takeSignInEvents(limit, organizationIds) {
        return takeSignInEvents(iam.db, { limit, organizationIds });
      },
      acknowledgeSignInEvents(ids) {
        return acknowledgeSignInEvents(iam.db, ids);
      },
    },
  };
}

function iamEnv(env: AppEnv): IamEnv {
  return {
    NODE_ENV: env.NODE_ENV,
    IAM_PORT: 3100,
    IAM_DATABASE_URL: env.IAM_DATABASE_URL,
    BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
    IAM_BASE_URL: env.IAM_BASE_URL,
    IAM_WEB_CLIENT_ID: env.IAM_WEB_CLIENT_ID,
    IAM_DISPLAY_NAME: env.IAM_DISPLAY_NAME,
    // In-process IAM never serves the sign-in page, so brand copy stays unset.
    IAM_SIGN_IN_BRAND: null,
    IAM_WEB_REDIRECT_URIS: [env.AUTH_REDIRECT_URI],
    IAM_WEB_POST_LOGOUT_REDIRECT_URIS: [env.AUTH_POST_LOGOUT_REDIRECT_URI],
    IAM_API_AUDIENCE: env.IAM_API_AUDIENCE,
    IAM_TRUSTED_ORIGINS: [env.AUTH_WEB_ORIGIN],
    IAM_TRUSTED_PROXY_HOPS: 0,
    IAM_ENVIRONMENT_LABEL: null,
    // This process calls createAuth only. It does not register OAuth clients.
    nativeClient: null,
    dbPool: DEFAULT_POOL_SETTINGS,
    seed: null,
  };
}

function policyData(level: PolicyLevel, resolved: ResolvedPolicy): PolicyLevelData {
  return {
    id: level.id,
    version: level.version,
    updatedAt: level.updatedAt,
    updatedBy: level.updatedBy,
    overrides: { ...level.overrides },
    values: { ...resolved },
  };
}

function asDirectoryError(error: unknown): unknown {
  if (error instanceof NoticeError) {
    switch (error.code) {
      case 'organisation-missing':
        return new IdentityDirectoryError('organizationId', error.message);
      case 'application-unknown':
        return new IdentityDirectoryError('application', error.message);
      case 'text-invalid':
        return new IdentityDirectoryError('text', error.message);
      case 'period-invalid':
        return new IdentityDirectoryError('validTo', error.message);
    }
  }
  if (error instanceof PolicyError) {
    switch (error.code) {
      case 'organisation-missing':
        return new IdentityDirectoryError('organizationId', error.message);
      case 'application-unknown':
        return new IdentityDirectoryError('application', error.message);
      case 'value-invalid':
        return new IdentityDirectoryError('values', error.message);
      case 'value-not-read':
        return new IdentityDirectoryError(
          'values',
          error.message,
          error.fields.map((field) => ({
            field: `values.${field}`,
            message: 'This value is not used at this level; set it for the customer.',
          })),
        );
    }
  }
  if (!(error instanceof IdentityError)) {
    return error;
  }
  switch (error.code) {
    case 'organisation-missing':
      return new IdentityDirectoryError('organizationId', error.message);
    case 'identity-check-missing':
      return new IdentityDirectoryError('identityCheck', error.message);
    case 'user-missing':
    case 'login-in-use':
      return new IdentityDirectoryError('user', error.message);
    case 'login-taken':
    case 'login-invalid':
      return new IdentityDirectoryError('employeeCode', error.message);
  }
}
