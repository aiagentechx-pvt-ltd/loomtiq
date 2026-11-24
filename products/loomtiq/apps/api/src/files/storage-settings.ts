import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { z } from 'zod';

/** Where `FILE_STORAGE_PATH` points when it is not set. Relative to the working directory. */
export const DEFAULT_FILE_STORAGE_PATH = '.data/files';

export type FileStorageSettings =
  | { kind: 'local'; path: string; signingKey: Buffer }
  | {
      kind: 's3';
      bucket: string;
      region: string;
      accessKeyId: string;
      secretAccessKey: string;
      endpoint?: string;
    }
  | {
      kind: 'azure';
      account: string;
      container: string;
      accountKey: string;
      endpoint?: string;
    };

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
  }, 'must be an http or https URL');

/** The raw settings, each optional. `checkFileStorage` says which ones the chosen backend needs. */
export const fileStorageShape = {
  FILE_STORAGE: z.enum(['local', 's3', 'azure']).default('local'),
  FILE_STORAGE_PATH: z.string().min(1).optional(),
  FILE_UPLOAD_SIGNING_KEY: z.string().min(1).optional(),
  S3_BUCKET: z.string().min(1).optional(),
  S3_REGION: z.string().min(1).optional(),
  S3_ENDPOINT: httpUrl.optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  AZURE_STORAGE_ACCOUNT: z.string().min(1).optional(),
  AZURE_STORAGE_CONTAINER: z.string().min(1).optional(),
  AZURE_STORAGE_KEY: z.string().min(1).optional(),
  AZURE_STORAGE_CONNECTION_STRING: z.string().min(1).optional(),
} as const;

export type RawFileStorage = z.infer<ReturnType<typeof z.object<typeof fileStorageShape>>>;

export const FILE_STORAGE_KEYS = Object.keys(fileStorageShape) as (keyof RawFileStorage)[];

const REQUIRED: Record<'s3' | 'azure', readonly (keyof RawFileStorage)[]> = {
  s3: ['S3_BUCKET', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'],
  azure: ['AZURE_STORAGE_ACCOUNT', 'AZURE_STORAGE_CONTAINER'],
};

function decodeSigningKey(value: string | undefined): Buffer | null {
  if (!value) return null;
  const key = Buffer.from(value, 'base64');
  return key.length >= 32 ? key : null;
}

function connectionPart(connection: string | undefined, name: string): string | undefined {
  const found = connection
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return found?.slice(name.length + 1) || undefined;
}

/** The backend is whatever `FILE_STORAGE` says. It is never guessed from the other variables. */
export function checkFileStorage(
  value: RawFileStorage & { NODE_ENV?: string },
  context: z.RefinementCtx,
): void {
  const missing = (name: keyof RawFileStorage, message: string) =>
    context.addIssue({ code: 'custom', path: [name], message });
  if (value.FILE_STORAGE === 'local') {
    // With nothing configured, local files work: outside production an unset key is a throwaway one.
    // Production needs a fixed key, so every API instance accepts a link another one issued.
    const required = value.NODE_ENV === 'production' || value.FILE_UPLOAD_SIGNING_KEY !== undefined;
    if (required && !decodeSigningKey(value.FILE_UPLOAD_SIGNING_KEY)) {
      missing(
        'FILE_UPLOAD_SIGNING_KEY',
        'FILE_UPLOAD_SIGNING_KEY must be at least 32 bytes, base64-encoded (required in production when FILE_STORAGE is local)',
      );
    }
    return;
  }
  for (const name of REQUIRED[value.FILE_STORAGE]) {
    if (!value[name]) {
      missing(name, `${name} is required when FILE_STORAGE is ${value.FILE_STORAGE}`);
    }
  }
  if (
    value.FILE_STORAGE === 'azure' &&
    !value.AZURE_STORAGE_KEY &&
    !connectionPart(value.AZURE_STORAGE_CONNECTION_STRING, 'AccountKey')
  ) {
    missing(
      'AZURE_STORAGE_KEY',
      'AZURE_STORAGE_KEY, or AZURE_STORAGE_CONNECTION_STRING with an AccountKey, is required when FILE_STORAGE is azure',
    );
  }
}

/** Turns checked settings into the one backend the API will use. Call after `checkFileStorage` passed. */
export function resolveFileStorage(value: RawFileStorage): FileStorageSettings {
  if (value.FILE_STORAGE === 'local') {
    return {
      kind: 'local',
      path: resolve(value.FILE_STORAGE_PATH ?? DEFAULT_FILE_STORAGE_PATH),
      signingKey: decodeSigningKey(value.FILE_UPLOAD_SIGNING_KEY) ?? randomBytes(32),
    };
  }
  if (value.FILE_STORAGE === 's3') {
    return {
      kind: 's3',
      bucket: value.S3_BUCKET as string,
      region: value.S3_REGION as string,
      accessKeyId: value.S3_ACCESS_KEY_ID as string,
      secretAccessKey: value.S3_SECRET_ACCESS_KEY as string,
      ...(value.S3_ENDPOINT ? { endpoint: value.S3_ENDPOINT } : {}),
    };
  }
  const connection = value.AZURE_STORAGE_CONNECTION_STRING;
  const endpoint = connectionPart(connection, 'BlobEndpoint');
  return {
    kind: 'azure',
    account: value.AZURE_STORAGE_ACCOUNT as string,
    container: value.AZURE_STORAGE_CONTAINER as string,
    accountKey: (value.AZURE_STORAGE_KEY ?? connectionPart(connection, 'AccountKey')) as string,
    ...(endpoint ? { endpoint } : {}),
  };
}
