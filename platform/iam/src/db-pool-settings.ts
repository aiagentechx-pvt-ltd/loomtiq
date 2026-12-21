import { z } from 'zod';
import {
  DEFAULT_CONNECTION_TIMEOUT_MS,
  DEFAULT_IDLE_TIMEOUT_MS,
  DEFAULT_POOL_MAX,
  type IamPoolSettings,
} from './db.js';

type WholeNumberSetting = { name: string; fallback: number; min: number; max: number };

/** An optional whole number in a range; unset or empty gives the default. The message names the variable and the value. */
function wholeNumberSetting({ name, fallback, min, max }: WholeNumberSetting) {
  return z.union([z.string(), z.undefined()]).transform((value, context) => {
    if (value === undefined || value === '') {
      return fallback;
    }
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
      context.addIssue({
        code: 'custom',
        message: `${name} must be a whole number from ${min} to ${max}, got "${value}"`,
      });
      return z.NEVER;
    }
    return parsed;
  });
}

/** The `IAM_DB_*` fields of the environment schema. */
export const dbPoolFields = {
  IAM_DB_POOL_MAX: wholeNumberSetting({
    name: 'IAM_DB_POOL_MAX',
    fallback: DEFAULT_POOL_MAX,
    min: 1,
    max: 100,
  }),
  IAM_DB_CONNECTION_TIMEOUT_MS: wholeNumberSetting({
    name: 'IAM_DB_CONNECTION_TIMEOUT_MS',
    fallback: DEFAULT_CONNECTION_TIMEOUT_MS,
    min: 100,
    max: 120_000,
  }),
  IAM_DB_IDLE_TIMEOUT_MS: wholeNumberSetting({
    name: 'IAM_DB_IDLE_TIMEOUT_MS',
    fallback: DEFAULT_IDLE_TIMEOUT_MS,
    min: 100,
    max: 3_600_000,
  }),
};

type DbPoolFields = {
  IAM_DB_POOL_MAX: number;
  IAM_DB_CONNECTION_TIMEOUT_MS: number;
  IAM_DB_IDLE_TIMEOUT_MS: number;
};

/** Separates the `IAM_DB_*` values from the rest of the settings and names them as pool settings. */
export function splitDbPool<Settings extends DbPoolFields>(
  settings: Settings,
): { dbPool: IamPoolSettings; rest: Omit<Settings, keyof DbPoolFields> } {
  const {
    IAM_DB_POOL_MAX: max,
    IAM_DB_CONNECTION_TIMEOUT_MS: connectionTimeoutMs,
    IAM_DB_IDLE_TIMEOUT_MS: idleTimeoutMs,
    ...rest
  } = settings;
  return { dbPool: { max, connectionTimeoutMs, idleTimeoutMs }, rest };
}
