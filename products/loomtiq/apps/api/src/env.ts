import { isAbsolute } from 'node:path';
import { issuerFromBaseUrl } from '@loomtiq/auth';
import { COMMAND_RECEIPT_RETENTION_DAYS } from '@loomtiq/write';
import { InvalidNetworkError, parseNetworks } from '@loomtiq/print';
import { z } from 'zod';
import { checkFcm, FCM_KEYS, fcmShape, resolveFcm, type FcmSettings } from './push/fcm-settings';
import {
  checkFileStorage,
  FILE_STORAGE_KEYS,
  fileStorageShape,
  resolveFileStorage,
  type FileStorageSettings,
  type RawFileStorage,
} from './files/storage-settings';

/**
 * The web app offers a kept command again for 7 days (`SEND_AGAIN_DAYS` in `platform/ui`). A receipt
 * deleted before then would let that command be saved twice, so receipts live at least a day longer.
 */
const RECEIPT_RETENTION_DAYS_MIN = 8;
export const OUTBOX_RETENTION_DAYS_DEFAULT = 90;
/** Leaves more than a week to look into a document that did not arrive. */
const OUTBOX_RETENTION_DAYS_MIN = 8;
/** Ten years. A much longer time gives a cut-off date that the database refuses, on every pass. */
const OUTBOX_RETENTION_DAYS_MAX = 3_650;
/** Six hours. */
export const PRUNE_INTERVAL_MINUTES_DEFAULT = 360;
/** An hour to a week: a pass reads every tenant, so more often is load, and less often is a backlog. */
const PRUNE_INTERVAL_MINUTES_MIN = 60;
const PRUNE_INTERVAL_MINUTES_MAX = 10_080;
export const PRUNE_MAX_PER_TENANT_DEFAULT = 1_000;
const PRUNE_MAX_PER_TENANT_MIN = 100;
/** A higher limit would let one tenant's backlog hold up the others in a pass. */
const PRUNE_MAX_PER_TENANT_MAX = 10_000;

const pruneIntervalMinutes = z.coerce
  .number()
  .int()
  .max(PRUNE_INTERVAL_MINUTES_MAX)
  .refine(
    (minutes) => minutes === 0 || minutes >= PRUNE_INTERVAL_MINUTES_MIN,
    `must be 0 (no pruning) or at least ${PRUNE_INTERVAL_MINUTES_MIN} minutes`,
  )
  .default(PRUNE_INTERVAL_MINUTES_DEFAULT);
const pruneMaxPerTenant = z.coerce
  .number()
  .int()
  .min(PRUNE_MAX_PER_TENANT_MIN)
  .max(PRUNE_MAX_PER_TENANT_MAX)
  .default(PRUNE_MAX_PER_TENANT_DEFAULT);

const postgresUrl = z
  .string()
  .min(1)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'postgres:' || url.protocol === 'postgresql:';
    } catch {
      return false;
    }
  }, 'must be a postgres connection string');

const port = z.union([z.string(), z.number(), z.undefined()]).transform((value, context) => {
  if (value === undefined || value === '') {
    return 3000;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    context.addIssue({
      code: 'custom',
      message: 'PORT must be a positive integer',
    });
    return z.NEVER;
  }
  return parsed;
});

const httpUrl = z
  .string()
  .min(1)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'must be an absolute http(s) URL');

const iamBaseUrl = z
  .string()
  .min(1)
  .transform((value, context) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      context.addIssue({ code: 'custom', message: 'IAM_BASE_URL must be an absolute http(s) URL' });
      return z.NEVER;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      context.addIssue({ code: 'custom', message: 'IAM_BASE_URL must be an absolute http(s) URL' });
      return z.NEVER;
    }
    if ((url.pathname !== '/' && url.pathname !== '') || url.search !== '' || url.hash !== '') {
      context.addIssue({
        code: 'custom',
        message: 'IAM_BASE_URL is the issuer origin. The api appends /api/auth.',
      });
      return z.NEVER;
    }
    return url.origin;
  });

const sessionKey = z
  .string()
  .min(1)
  .transform((value, context) => {
    const key = Buffer.from(value, 'base64');
    if (key.length !== 32) {
      context.addIssue({
        code: 'custom',
        message: 'AUTH_SESSION_KEY must be 32 bytes, base64-encoded',
      });
      return z.NEVER;
    }
    return key;
  });

/**
 * An allow-list that opens most of the address space defeats the guard (ADR-0033 D3), so a range
 * may hold at most a /8 of addresses. Printers sit in a site's own network, which is far smaller.
 */
const PRINT_NETWORK_ADDRESSES_MAX = 2 ** 24;

type PrintEntryProblem = 'not_a_range' | 'too_wide';

function problemWithPrintEntry(entry: string): PrintEntryProblem | null {
  try {
    const [network] = parseNetworks(entry);
    if (!network) {
      return 'not_a_range';
    }
    const addressCount = network.lastAddress - network.firstAddress + 1;
    return addressCount > PRINT_NETWORK_ADDRESSES_MAX ? 'too_wide' : null;
  } catch (error) {
    if (error instanceof InvalidNetworkError) {
      return 'not_a_range';
    }
    throw error;
  }
}

const PRINT_ENTRY_MESSAGES: Record<PrintEntryProblem, string> = {
  not_a_range: 'is not an IPv4 range such as 192.168.10.0/24',
  too_wide: 'is wider than a /8, which would allow far more than a site network',
};

/**
 * A comma-separated list of IPv4 ranges. A bad entry is named by its place in the list and never
 * echoed. A blank value is valid: it means printing is off.
 */
const printNetworks = z
  .string()
  .default('')
  .superRefine((value, context) => {
    if (value.trim() === '') {
      return;
    }
    value.split(',').forEach((entry, index) => {
      const problem = problemWithPrintEntry(entry);
      if (problem === null) {
        return;
      }
      context.addIssue({
        code: 'custom',
        message: `PRINT_ALLOWED_NETWORKS entry ${index + 1} ${PRINT_ENTRY_MESSAGES[problem]}`,
      });
    });
  });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: port,
    DATABASE_URL: postgresUrl,
    IAM_DATABASE_URL: postgresUrl,
    BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET must be at least 32 characters'),
    IAM_BASE_URL: iamBaseUrl,
    IAM_API_AUDIENCE: httpUrl,
    IAM_WEB_CLIENT_ID: z.string().trim().min(1),
    /** Same product display name IAM shows on sign-in. Required with the IAM settings. */
    IAM_DISPLAY_NAME: z.string().trim().min(1),
    AUTH_REDIRECT_URI: httpUrl,
    AUTH_POST_LOGOUT_REDIRECT_URI: httpUrl,
    AUTH_WEB_ORIGIN: httpUrl,
    AUTH_SESSION_KEY: sessionKey,
    /** Reverse proxies in front of the api that add to X-Forwarded-For. 0 (the default): none, the socket's address is the client's. */
    TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    /** Most connections the main pool opens per replica. */
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    /** `off` on an extra replica: no employment-exit or sign-in event worker starts there. */
    BACKGROUND_WORKERS: z.enum(['on', 'off']).default('on'),
    /** Command receipts older than this many days are pruned. */
    RECEIPT_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .min(RECEIPT_RETENTION_DAYS_MIN)
      .default(COMMAND_RECEIPT_RETENTION_DAYS),
    /** Minutes between prune passes, from an hour to a week. 0 starts no prune timer. */
    RECEIPT_PRUNE_INTERVAL_MINUTES: pruneIntervalMinutes,
    /** Most receipts one prune pass deletes for one tenant; the next pass continues. */
    RECEIPT_PRUNE_MAX_PER_TENANT: pruneMaxPerTenant,
    /** Outbox events posted longer ago than this many days are deleted, once no connection needs them. */
    OUTBOX_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .min(OUTBOX_RETENTION_DAYS_MIN)
      .max(OUTBOX_RETENTION_DAYS_MAX)
      .default(OUTBOX_RETENTION_DAYS_DEFAULT),
    /** Minutes between passes of the outbox pruning, as for the receipts. */
    OUTBOX_PRUNE_INTERVAL_MINUTES: pruneIntervalMinutes,
    /** Most outbox events one pass deletes for one tenant; the next pass continues. */
    OUTBOX_PRUNE_MAX_PER_TENANT: pruneMaxPerTenant,
    /**
     * When `true`, the first user who signs in becomes the owner (same one-user-no-role rule as
     * development). Set for the first production sign-in, then remove it.
     */
    ACCESS_BOOTSTRAP_OWNER: z.enum(['true', 'false']).default('false'),
    /** The IPv4 ranges a printer address must sit in. Empty (the default): printing is off. */
    PRINT_ALLOWED_NETWORKS: printNetworks,
    /**
     * The existing folder that file connections write below, one folder for each tenant. Every
     * replica sees the same one. Left out: no file adapter, so nothing is sent.
     */
    INTEGRATION_FILE_ROOT: z.string().refine(isAbsolute, 'must be a full path').optional(),
    /** The templates this deployment runs, such as `apparel`. `modules/edition.ts` checks them. Left out: apparel. */
    EDITION: z.string().optional(),
    /** The trace collector. `observability/tracing.ts` reads it before this file is loaded. */
    OTEL_EXPORTER_OTLP_ENDPOINT: httpUrl.optional(),
    ...fileStorageShape,
    ...fcmShape,
  })
  .superRefine(checkFileStorage)
  .superRefine(checkFcm);

type ParsedEnv = z.infer<typeof envSchema>;

export interface AppEnv extends Omit<
  ParsedEnv,
  | 'AUTH_SESSION_KEY'
  | 'TRUSTED_PROXY_HOPS'
  | 'DATABASE_POOL_MAX'
  | 'BACKGROUND_WORKERS'
  | 'RECEIPT_RETENTION_DAYS'
  | 'RECEIPT_PRUNE_INTERVAL_MINUTES'
  | 'RECEIPT_PRUNE_MAX_PER_TENANT'
  | 'OUTBOX_RETENTION_DAYS'
  | 'OUTBOX_PRUNE_INTERVAL_MINUTES'
  | 'OUTBOX_PRUNE_MAX_PER_TENANT'
  | 'ACCESS_BOOTSTRAP_OWNER'
  | 'PRINT_ALLOWED_NETWORKS'
  | keyof RawFileStorage
  | (typeof FCM_KEYS)[number]
> {
  /** See `TRUSTED_PROXY_HOPS`. A test that builds an `AppEnv` by hand may leave it out: no proxy is trusted. */
  TRUSTED_PROXY_HOPS?: number;
  /** See `DATABASE_POOL_MAX`. A hand-built `AppEnv` may leave it out: 10. */
  DATABASE_POOL_MAX?: number;
  /** See `BACKGROUND_WORKERS`. A hand-built `AppEnv` may leave it out: the workers run. */
  BACKGROUND_WORKERS?: 'on' | 'off';
  /** See `RECEIPT_RETENTION_DAYS`, `RECEIPT_PRUNE_INTERVAL_MINUTES` and `RECEIPT_PRUNE_MAX_PER_TENANT`. A hand-built `AppEnv` may leave them out: the defaults apply. */
  RECEIPT_RETENTION_DAYS?: number;
  RECEIPT_PRUNE_INTERVAL_MINUTES?: number;
  RECEIPT_PRUNE_MAX_PER_TENANT?: number;
  /** The same three for outbox events. A hand-built `AppEnv` may leave them out: the defaults apply. */
  OUTBOX_RETENTION_DAYS?: number;
  OUTBOX_PRUNE_INTERVAL_MINUTES?: number;
  OUTBOX_PRUNE_MAX_PER_TENANT?: number;
  /**
   * See `ACCESS_BOOTSTRAP_OWNER`. A test that builds an `AppEnv` by hand may leave it out: bootstrap
   * stays off unless `NODE_ENV` is development.
   */
  ACCESS_BOOTSTRAP_OWNER?: 'true' | 'false';
  /** See `PRINT_ALLOWED_NETWORKS`. A hand-built `AppEnv` may leave it out: printing is off. */
  PRINT_ALLOWED_NETWORKS?: string;
  iamIssuer: string;
  sessionKey: Buffer;
  /**
   * The one file-storage backend, chosen by `FILE_STORAGE` (default `local`). `loadEnv` always
   * sets it. A test that builds an `AppEnv` by hand may leave it out and pass `files.storage`
   * to `AppModule.register`; without both, the host uses local files with a throwaway signing key.
   */
  fileStorage?: FileStorageSettings;
  /** Set when `FCM_SERVICE_ACCOUNT_JSON` is. Absent means the push channel uses the fake sender. */
  fcm?: FcmSettings;
}

export class EnvironmentSettingsError extends Error {
  constructor(details: string) {
    super(`Invalid environment settings:\n${details}`);
    this.name = 'EnvironmentSettingsError';
  }
}

/** Whether Access may grant the first user the owner role at sign-in. */
export function bootstrapOwnerEnabled(
  env: Pick<AppEnv, 'NODE_ENV'> & { ACCESS_BOOTSTRAP_OWNER?: 'true' | 'false' },
): boolean {
  return env.NODE_ENV === 'development' || env.ACCESS_BOOTSTRAP_OWNER === 'true';
}

function blankToUndefined(value: string | undefined): string | undefined {
  return value === '' ? undefined : value;
}

function optionalFcm(fcm: FcmSettings | undefined): { fcm?: FcmSettings } {
  return fcm ? { fcm } : {};
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse({
    NODE_ENV: source.NODE_ENV,
    PORT: source.PORT,
    DATABASE_URL: source.DATABASE_URL,
    IAM_DATABASE_URL: source.IAM_DATABASE_URL,
    BETTER_AUTH_SECRET: source.BETTER_AUTH_SECRET,
    IAM_BASE_URL: source.IAM_BASE_URL,
    IAM_API_AUDIENCE: source.IAM_API_AUDIENCE,
    IAM_WEB_CLIENT_ID: source.IAM_WEB_CLIENT_ID,
    IAM_DISPLAY_NAME: source.IAM_DISPLAY_NAME,
    AUTH_REDIRECT_URI: source.AUTH_REDIRECT_URI,
    AUTH_POST_LOGOUT_REDIRECT_URI: source.AUTH_POST_LOGOUT_REDIRECT_URI,
    AUTH_WEB_ORIGIN: source.AUTH_WEB_ORIGIN,
    AUTH_SESSION_KEY: source.AUTH_SESSION_KEY,
    TRUSTED_PROXY_HOPS: blankToUndefined(source.TRUSTED_PROXY_HOPS),
    DATABASE_POOL_MAX: blankToUndefined(source.DATABASE_POOL_MAX),
    BACKGROUND_WORKERS: blankToUndefined(source.BACKGROUND_WORKERS),
    RECEIPT_RETENTION_DAYS: blankToUndefined(source.RECEIPT_RETENTION_DAYS),
    RECEIPT_PRUNE_INTERVAL_MINUTES: blankToUndefined(source.RECEIPT_PRUNE_INTERVAL_MINUTES),
    RECEIPT_PRUNE_MAX_PER_TENANT: blankToUndefined(source.RECEIPT_PRUNE_MAX_PER_TENANT),
    OUTBOX_RETENTION_DAYS: blankToUndefined(source.OUTBOX_RETENTION_DAYS),
    OUTBOX_PRUNE_INTERVAL_MINUTES: blankToUndefined(source.OUTBOX_PRUNE_INTERVAL_MINUTES),
    OUTBOX_PRUNE_MAX_PER_TENANT: blankToUndefined(source.OUTBOX_PRUNE_MAX_PER_TENANT),
    ACCESS_BOOTSTRAP_OWNER: blankToUndefined(source.ACCESS_BOOTSTRAP_OWNER),
    PRINT_ALLOWED_NETWORKS: blankToUndefined(source.PRINT_ALLOWED_NETWORKS),
    INTEGRATION_FILE_ROOT: blankToUndefined(source.INTEGRATION_FILE_ROOT),
    EDITION: blankToUndefined(source.EDITION),
    OTEL_EXPORTER_OTLP_ENDPOINT: blankToUndefined(source.OTEL_EXPORTER_OTLP_ENDPOINT),
    ...Object.fromEntries(FILE_STORAGE_KEYS.map((name) => [name, blankToUndefined(source[name])])),
    ...Object.fromEntries(FCM_KEYS.map((name) => [name, blankToUndefined(source[name])])),
  });
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `- ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new EnvironmentSettingsError(details);
  }
  if (
    parsed.data.NODE_ENV === 'production' &&
    (source.TRUSTED_PROXY_HOPS === undefined || source.TRUSTED_PROXY_HOPS === '')
  ) {
    throw new EnvironmentSettingsError(
      '- TRUSTED_PROXY_HOPS: must be set in production. Give the number of reverse proxies in front of the api (0 if there are none): with a wrong number every client behind a proxy shares its address.',
    );
  }
  const { AUTH_SESSION_KEY, ...rest } = parsed.data;
  const app = Object.fromEntries(
    Object.entries(rest).filter(
      ([name]) => !FILE_STORAGE_KEYS.includes(name as never) && !FCM_KEYS.includes(name as never),
    ),
  ) as Omit<typeof rest, keyof RawFileStorage | (typeof FCM_KEYS)[number]>;
  return {
    ...app,
    iamIssuer: issuerFromBaseUrl(rest.IAM_BASE_URL),
    sessionKey: AUTH_SESSION_KEY,
    fileStorage: resolveFileStorage(rest),
    ...optionalFcm(resolveFcm(rest)),
  };
}
