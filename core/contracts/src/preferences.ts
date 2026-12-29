import { z } from 'zod';

/** The widths a My Home widget may take, in twelfths of the row. */
export const homeWidgetSpans = [3, 4, 5, 6, 7, 8, 12] as const;

export const preferenceLimits = {
  widgets: 24,
  dismissed: 50,
  quickAccess: 12,
  pinnedModules: 12,
  savedViews: 12,
} as const;

const savedViewSchema = z.object({
  name: z.string().trim().min(1).max(60),
  filters: z.object({
    search: z.string().optional(),
    itemId: z.uuid().optional(),
    variantId: z.uuid().optional(),
    locationId: z.uuid().optional(),
    locationType: z.string().min(1).optional(),
    status: z.string().min(1).optional(),
    stateKey: z.string().optional(),
    lotId: z.uuid().optional(),
  }),
  /** The same groupings as the stock group contract. */
  grouping: z.enum(['item_lot', 'place']),
});

export type SavedStockView = z.infer<typeof savedViewSchema>;

const savedViewsSchema = z.array(savedViewSchema).superRefine((views, context) => {
  const extra = views[preferenceLimits.savedViews];
  if (extra !== undefined) {
    context.addIssue({
      code: 'custom',
      message: `A person may save at most ${preferenceLimits.savedViews} views. "${extra.name}" is over the limit.`,
    });
  }
  const seen = new Set<string>();
  for (const view of views) {
    const nameKey = view.name.toLowerCase();
    if (seen.has(nameKey)) {
      context.addIssue({
        code: 'custom',
        message: `Two views are named "${view.name}".`,
      });
    }
    seen.add(nameKey);
  }
});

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
const userPreferencesFields = z.object({
  startOn: z.string().nullable(),
  home: homePreferencesSchema.nullable(),
  quickAccess: z.array(z.string()).max(preferenceLimits.quickAccess).nullable(),
  pinnedModules: z.array(z.string()).max(preferenceLimits.pinnedModules).nullable(),
  shellLayout: z.record(z.string(), z.unknown()).nullable(),
  savedViews: savedViewsSchema.nullable(),
});

export const userPreferencesSchema = userPreferencesFields.extend({
  /** Null when the person has saved none, including preferences stored before views existed. */
  savedViews: savedViewsSchema.nullable().default(null),
});

export type UserPreferences = z.infer<typeof userPreferencesSchema>;

/** `PATCH /auth/preferences`: a partial write. `null` resets a key; an unknown key is refused (WRITE-001). */
export const updatePreferencesSchema = userPreferencesFields.omit({ savedViews: true }).partial().strict();

export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;
