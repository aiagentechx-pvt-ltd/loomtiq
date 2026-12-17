import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { FcmServiceAccount } from '@loomtiq/notify';

/** What the host needs to build the FCM sender. Absent when no service account is set. */
export interface FcmSettings {
  serviceAccount: FcmServiceAccount;
  projectId: string;
}

const serviceAccountFile = z.object({
  client_email: z.string().min(1),
  private_key: z.string().min(1),
  token_uri: z.url().optional(),
});

/**
 * The JSON of a Google service account, given as the JSON itself or as the path of a secret file
 * that holds it. Problems are reported by name only: the text of a key never reaches a message.
 */
function readServiceAccount(value: string, context: z.RefinementCtx): FcmServiceAccount {
  const fail = (message: string) => {
    context.addIssue({ code: 'custom', message });
    return z.NEVER;
  };
  let text = value;
  if (!value.trimStart().startsWith('{')) {
    try {
      text = readFileSync(value, 'utf8');
    } catch {
      return fail(
        'FCM_SERVICE_ACCOUNT_JSON must be the service account JSON or the path of a readable file that holds it',
      );
    }
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail('FCM_SERVICE_ACCOUNT_JSON does not hold valid JSON');
  }
  const parsed = serviceAccountFile.safeParse(json);
  if (!parsed.success) {
    return fail(
      'FCM_SERVICE_ACCOUNT_JSON needs client_email and private_key (and token_uri, when present, must be a URL)',
    );
  }
  return {
    clientEmail: parsed.data.client_email,
    privateKey: parsed.data.private_key,
    ...(parsed.data.token_uri ? { tokenUri: parsed.data.token_uri } : {}),
  };
}

export const fcmShape = {
  FCM_SERVICE_ACCOUNT_JSON: z.string().min(1).transform(readServiceAccount).optional(),
  FCM_PROJECT_ID: z.string().trim().min(1).optional(),
} as const;

export const FCM_KEYS = ['FCM_SERVICE_ACCOUNT_JSON', 'FCM_PROJECT_ID'] as const;

interface ParsedFcm {
  FCM_SERVICE_ACCOUNT_JSON?: FcmServiceAccount | undefined;
  FCM_PROJECT_ID?: string | undefined;
}

/** The project id is required once an account is set. With no account the host uses the fake sender. */
export function checkFcm(value: ParsedFcm, context: z.RefinementCtx): void {
  if (value.FCM_SERVICE_ACCOUNT_JSON && !value.FCM_PROJECT_ID) {
    context.addIssue({
      code: 'custom',
      path: ['FCM_PROJECT_ID'],
      message: 'FCM_PROJECT_ID is required when FCM_SERVICE_ACCOUNT_JSON is set',
    });
  }
}

export function resolveFcm(value: ParsedFcm): FcmSettings | undefined {
  if (!value.FCM_SERVICE_ACCOUNT_JSON || !value.FCM_PROJECT_ID) return undefined;
  return { serviceAccount: value.FCM_SERVICE_ACCOUNT_JSON, projectId: value.FCM_PROJECT_ID };
}
