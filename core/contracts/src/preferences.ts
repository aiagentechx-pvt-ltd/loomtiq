import { z } from 'zod';

/** The widths a My Home widget may take, in twelfths of the row. */
export const homeWidgetSpans = [3, 4, 5, 6, 7, 8, 12] as const;

export const preferenceLimits = { widgets: 24, dismissed: 50, quickAccess: 12, pinnedModules: 12 } as const;

const spanSchema = z.union([
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal(7),
  z.literal(8),
  z.literal(12),
]);

/** My Home layout: widgets in page order, the suggestions strip state and the suggestions the user dismissed. */
export const homePreferencesSchema = z.object({
  widgets: z.array(z.object({ id: z.string(), span: spanSchema }).strict()).max(preferenceLimits.widgets),
  suggestions: z.enum(['shown', 'hidden']),
  dismissed: z.array(z.string()).max(preferenceLimits.dismissed),
});

export type HomePreferences = z.infer<typeof homePreferencesSchema>;

/**
 * `GET /auth/preferences` (inside `{ data }`). `null` means not set. Unknown keys
 * are stripped on read. The API refuses a write to `shellLayout` until the server stores layouts (see ADR-0015).
 */
export const userPreferencesSchema = z.object({
  startOn: z.string().nullable(),
  home: homePreferencesSchema.nullable(),
  quickAccess: z.array(z.string()).max(preferenceLimits.quickAccess).nullable(),
  pinnedModules: z.array(z.string()).max(preferenceLimits.pinnedModules).nullable(),
  shellLayout: z.record(z.string(), z.unknown()).nullable(),
});

export type UserPreferences = z.infer<typeof userPreferencesSchema>;

/** `PATCH /auth/preferences`: a partial write. `null` resets a key; an unknown key is refused (WRITE-001). */
export const updatePreferencesSchema = userPreferencesSchema.partial().strict();

export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;
