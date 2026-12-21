import { z } from 'zod';

/** The settings the sign-in and the launcher need, keyed by the Expo config `extra` field that carries each. */
const settingsSchema = z.object({
  iamIssuer: z.string().url(),
  iamNativeClientId: z.string().min(1),
  iamRedirectUri: z.string().min(1),
  iamApiAudience: z.string().min(1),
  deviceUnitCode: z.string().min(1),
  deviceGateName: z.string().min(1),
  deviceIdleMinutes: z.coerce.number().int().positive(),
  apiBaseUrl: z.string().url(),
});

export type AppSettings = z.infer<typeof settingsSchema>;

/** Where an operator fixes each field; the start-up error names it. */
const settingNames = {
  iamIssuer: 'EXPO_PUBLIC_IAM_ISSUER',
  iamNativeClientId: 'EXPO_PUBLIC_IAM_NATIVE_CLIENT_ID',
  iamRedirectUri: 'iamRedirectUri in app.config.ts',
  iamApiAudience: 'EXPO_PUBLIC_IAM_API_AUDIENCE',
  deviceUnitCode: 'EXPO_PUBLIC_UNIT_CODE',
  deviceGateName: 'EXPO_PUBLIC_GATE_NAME',
  deviceIdleMinutes: 'EXPO_PUBLIC_IDLE_MINUTES',
  apiBaseUrl: 'EXPO_PUBLIC_API_BASE_URL',
} as const satisfies Record<keyof AppSettings, string>;

const WHOLE_CONFIG_NAME = 'extra in app.config.ts';

type SettingsResult = { ok: true; settings: AppSettings } | { ok: false; settingName: string };

/** Reads the app's settings from the Expo config `extra`; the first bad one is named. */
export function readSettings(extra: unknown): SettingsResult {
  const parsed = settingsSchema.safeParse(extra ?? {});
  if (parsed.success) {
    return { ok: true, settings: parsed.data };
  }
  const failedField = parsed.error.issues[0]?.path[0];
  const field = settingsSchema.keyof().options.find((name) => name === failedField);
  return { ok: false, settingName: field ? settingNames[field] : WHOLE_CONFIG_NAME };
}
