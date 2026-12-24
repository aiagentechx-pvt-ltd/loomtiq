import { z } from 'zod';

export const fileFormats = ['json', 'csv'] as const;

/** Where a connection's sandbox files go, below its own folder. */
export const SANDBOX_FOLDER = 'sandbox';

const FOLDER_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}(\/[a-z0-9][a-z0-9_-]{0,39}){0,3}$/;

export const fileSettingsSchema = z.strictObject({
  /** Below the tenant's own folder. Never absolute. */
  folder: z
    .string()
    .regex(FOLDER_PATTERN, {
      abort: true,
      error:
        'A folder is 1 to 4 names joined by "/". A name has up to 40 small letters, digits, "_" or "-".',
    })
    .refine((folder) => !folder.split('/').includes(SANDBOX_FOLDER), {
      message: `No name in the folder can be "${SANDBOX_FOLDER}": sandbox files go there.`,
    }),
  format: z.enum(fileFormats, 'Choose json or csv.'),
});

export type FileSettings = z.infer<typeof fileSettingsSchema>;

/** One problem per setting, naming its key. An unknown setting is a problem of its own. */
export function settingProblems(
  settings: Readonly<Record<string, string>>,
): { key: string; message: string }[] {
  const parsed = fileSettingsSchema.safeParse(settings);
  if (parsed.success) {
    return [];
  }
  return parsed.error.issues.flatMap((issue) =>
    issue.code === 'unrecognized_keys'
      ? issue.keys.map((key) => ({ key, message: `The file adapter has no setting "${key}".` }))
      : [{ key: String(issue.path[0]), message: issue.message }],
  );
}
