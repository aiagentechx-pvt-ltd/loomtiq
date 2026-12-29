import {
  updatePreferencesSchema,
  userPreferencesSchema,
  type SavedStockView,
  type UpdatePreferencesInput,
  type UserPreferences,
} from '@loomtiq/contracts';
import { z } from 'zod';

/** Reached only through `await import('../session/preferences')`: it carries the full zod. */
export interface PreferencesClient {
  read(): Promise<UserPreferences>;
  update(patch: UpdatePreferencesInput): Promise<UserPreferences>;
}

const answerSchema = z.object({ data: userPreferencesSchema });

/** GET and PATCH /auth/preferences, body { data }. Validates the patch before sending and the answer after. Throws on a non-2xx status. */
export function httpPreferencesClient(fetchFn: typeof fetch = fetch): PreferencesClient {
  async function answer(response: Response): Promise<UserPreferences> {
    if (!response.ok) {
      throw new Error(`preferences: ${response.status}`);
    }
    return answerSchema.parse(await response.json()).data;
  }
  return {
    async read() {
      return answer(await fetchFn('/auth/preferences', { credentials: 'same-origin' }));
    },
    async update(patch) {
      const body = updatePreferencesSchema.parse(patch);
      return answer(
        await fetchFn('/auth/preferences', {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    },
  };
}

/** The signed-in user's preferences. The session cookie says whose they are. */
export function preferencesClientFor(): PreferencesClient {
  return httpPreferencesClient();
}

/** The views a preferences read holds. Null, and a read still under way, mean none yet. */
export function savedStockViewsOf(
  savedViews: UserPreferences['savedViews'] | undefined,
): readonly SavedStockView[] {
  return savedViews ?? [];
}
