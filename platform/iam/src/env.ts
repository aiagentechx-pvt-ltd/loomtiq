import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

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
  }, 'IAM_DATABASE_URL must be a postgres connection string');

const port = z.union([z.string(), z.number(), z.undefined()]).transform((value, context) => {
  if (value === undefined || value === '') {
    return 3100;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    context.addIssue({
      code: 'custom',
      message: 'IAM_PORT must be a positive integer',
    });
    return z.NEVER;
  }
  return parsed;
});

function isHttpUrl(value: string): URL | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return undefined;
    }
    if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
      return undefined;
    }
    return url;
  } catch {
    return undefined;
  }
}

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

const absoluteUrlList = z
  .string()
  .min(1)
  .transform((value, context) => {
    const items = value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (items.length === 0) {
      context.addIssue({
        code: 'custom',
        message: 'at least one absolute http(s) URL is required',
      });
      return z.NEVER;
    }
    for (const item of items) {
      if (!isHttpUrl(item)) {
        context.addIssue({
          code: 'custom',
          message: `${item} must be an absolute http(s) URL`,
        });
        return z.NEVER;
      }
    }
    return items;
  });

const baseUrl = z
  .string()
  .min(1)
  .transform((value, context) => {
    const trimmed = value.trim().replace(/\/+$/, '');
    const url = isHttpUrl(trimmed);
    if (!url || url.pathname !== '/') {
      context.addIssue({
        code: 'custom',
        message: 'IAM_BASE_URL must be an origin with no path',
      });
      return z.NEVER;
    }
    if (url.protocol === 'http:' && !isLoopback(url.hostname)) {
      context.addIssue({
        code: 'custom',
        message: 'IAM_BASE_URL must use https, or http on localhost',
      });
      return z.NEVER;
    }
    return trimmed;
  });

const audience = z
  .string()
  .min(1)
  .transform((value, context) => {
    const trimmed = value.trim();
    if (!isHttpUrl(trimmed)) {
      context.addIssue({
        code: 'custom',
        message: 'IAM_API_AUDIENCE must be an absolute http(s) URL',
      });
      return z.NEVER;
    }
    return trimmed;
  });

const trustedProxyHops = z
  .union([z.string(), z.number(), z.undefined()])
  .transform((value, context) => {
    if (value === undefined || value === '') {
      return 0;
    }
    const parsed = typeof value === 'number' ? value : Number(value);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 5) {
      context.addIssue({
        code: 'custom',
        message: 'IAM_TRUSTED_PROXY_HOPS must be a whole number from 0 to 5',
      });
      return z.NEVER;
    }
    return parsed;
  });

/** Icons the sign-in brand panel can draw as inline SVG. */
const SIGN_IN_BRAND_ICONS = [
  'truck',
  'gate',
  'box',
  'check',
  'shelf',
  'scissors',
] as const;

export type SignInBrandIcon = (typeof SIGN_IN_BRAND_ICONS)[number];

/** Plain brand copy: no markup characters. */
const brandPlain = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !/[<>]/.test(value), 'must not contain HTML');

const signInBrandStep = z.object({
  icon: z.enum(SIGN_IN_BRAND_ICONS),
  name: brandPlain,
  caption: brandPlain,
});

const signInBrandObject = z.object({
  tagLine: brandPlain.optional(),
  eyebrow: brandPlain.optional(),
  headline: brandPlain.optional(),
  lead: brandPlain.optional(),
  steps: z.array(signInBrandStep).max(6).optional(),
  loopLabel: brandPlain.optional(),
  chips: z.array(brandPlain).max(4).optional(),
});

export type SignInBrand = z.infer<typeof signInBrandObject>;

/**
 * Optional JSON for the sign-in brand panel (`IAM_SIGN_IN_BRAND`).
 * Empty or unset means the panel shows the product name only.
 */
const signInBrand = z
  .union([z.string(), z.undefined()])
  .transform((value, context): SignInBrand | null => {
    const trimmed = value?.trim() ?? '';
    if (trimmed === '') {
      return null;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'must be a JSON object',
      });
      return z.NEVER;
    }
    const checked = signInBrandObject.safeParse(parsed);
    if (!checked.success) {
      for (const issue of checked.error.issues) {
        context.addIssue({
          code: 'custom',
          message: issue.message,
          path: issue.path,
        });
      }
      return z.NEVER;
    }
    return checked.data;
  });

const baseSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  IAM_PORT: port,
  IAM_DATABASE_URL: postgresUrl,
  BETTER_AUTH_SECRET: z.string().min(32),
  IAM_BASE_URL: baseUrl,
  /** OIDC web client id for this deployment. No product default: each host sets its own. */
  IAM_WEB_CLIENT_ID: z.string().trim().min(1),
  /** Product name on the sign-in page and in OIDC client labels. No product default. */
  IAM_DISPLAY_NAME: z.string().trim().min(1),
  /**
   * Optional brand-panel copy for the sign-in page (JSON). Industry, country and ERP words
   * belong here, never in platform code. Unset: product name only.
   */
  IAM_SIGN_IN_BRAND: signInBrand,
  IAM_WEB_REDIRECT_URIS: absoluteUrlList,
  IAM_WEB_POST_LOGOUT_REDIRECT_URIS: absoluteUrlList,
  IAM_API_AUDIENCE: audience,
  IAM_TRUSTED_ORIGINS: absoluteUrlList,
  /** How many reverse proxies in front of IAM add to X-Forwarded-For. 0: none, the socket's address is the client's. */
  IAM_TRUSTED_PROXY_HOPS: trustedProxyHops,
  /** A label for a deployment that is not production ("Staging", "Demo"), shown in the sign-in footer. Unset: nothing is shown. */
  IAM_ENVIRONMENT_LABEL: z.union([z.string(), z.undefined()]).transform((value) => {
    const trimmed = value?.trim() ?? '';
    return trimmed === '' ? null : trimmed.slice(0, 40);
  }),
});

const seedSchema = z.object({
});

export type IamSeed = {
  loginId: string;
  password: string;
  orgSlug: string;
  orgName: string;
  hosts: string[];
};

export type IamEnv = z.infer<typeof baseSchema> & {
  seed: IamSeed | null;
};

export class EnvironmentSettingsError extends Error {
  constructor(details: string) {
    super(`Invalid environment settings:\n${details}`);
    this.name = 'EnvironmentSettingsError';
  }
}

function formatIssues(issues: readonly { path: PropertyKey[]; message: string }[]): string {
  return issues
    .map((issue) => `- ${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`)
    .join('\n');
}

export function loadDotEnv(start: string = process.cwd()): void {
  let dir = start;
  for (let depth = 0; depth < 8; depth += 1) {
    const candidate = resolve(dir, '.env');
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return;
    }
    const parent = resolve(dir, '..');
    if (parent === dir) {
      return;
    }
    dir = parent;
  }
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): IamEnv {
  const parsed = baseSchema.safeParse({
    NODE_ENV: source.NODE_ENV,
    IAM_PORT: source.IAM_PORT,
    IAM_DATABASE_URL: source.IAM_DATABASE_URL,
    BETTER_AUTH_SECRET: source.BETTER_AUTH_SECRET,
    IAM_BASE_URL: source.IAM_BASE_URL,
    IAM_WEB_CLIENT_ID: source.IAM_WEB_CLIENT_ID,
    IAM_DISPLAY_NAME: source.IAM_DISPLAY_NAME,
    IAM_SIGN_IN_BRAND: source.IAM_SIGN_IN_BRAND,
    IAM_WEB_REDIRECT_URIS: source.IAM_WEB_REDIRECT_URIS,
    IAM_WEB_POST_LOGOUT_REDIRECT_URIS: source.IAM_WEB_POST_LOGOUT_REDIRECT_URIS,
    IAM_API_AUDIENCE: source.IAM_API_AUDIENCE,
    IAM_TRUSTED_ORIGINS: source.IAM_TRUSTED_ORIGINS,
    IAM_TRUSTED_PROXY_HOPS: source.IAM_TRUSTED_PROXY_HOPS,
    IAM_ENVIRONMENT_LABEL: source.IAM_ENVIRONMENT_LABEL,
  });
  if (!parsed.success) {
    throw new EnvironmentSettingsError(formatIssues(parsed.error.issues));
  }
  if (
    parsed.data.NODE_ENV === 'production' &&
    (source.IAM_TRUSTED_PROXY_HOPS === undefined || source.IAM_TRUSTED_PROXY_HOPS === '')
  ) {
    throw new EnvironmentSettingsError(
      '- IAM_TRUSTED_PROXY_HOPS: must be set in production. Give the number of reverse proxies in front of IAM (0 if there are none): with a wrong number every client behind a proxy shares its address.',
    );
  }
  if (parsed.data.NODE_ENV !== 'development') {
    return { ...parsed.data, seed: null };
  }
  const seed = seedSchema.safeParse({
    IAM_SEED_LOGIN_ID: source.IAM_SEED_LOGIN_ID,
    IAM_SEED_PASSWORD: source.IAM_SEED_PASSWORD,
    IAM_SEED_ORG_SLUG: source.IAM_SEED_ORG_SLUG,
    IAM_SEED_ORG_NAME: source.IAM_SEED_ORG_NAME,
    IAM_SEED_HOSTS: source.IAM_SEED_HOSTS,
  });
  if (!seed.success) {
    throw new EnvironmentSettingsError(formatIssues(seed.error.issues));
  }
  return {
    ...parsed.data,
    seed: {
      loginId: seed.data.IAM_SEED_LOGIN_ID,
      password: seed.data.IAM_SEED_PASSWORD,
      orgSlug: seed.data.IAM_SEED_ORG_SLUG,
      orgName: seed.data.IAM_SEED_ORG_NAME ?? seed.data.IAM_SEED_ORG_SLUG,
      hosts: seed.data.IAM_SEED_HOSTS,
    },
  };
}
