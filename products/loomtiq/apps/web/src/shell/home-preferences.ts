import type { HomePreferences, UserPreferences } from '@loomtiq/contracts';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { HomeLayout } from '@loomtiq/ui/shell';
import { useCallback, useRef } from 'react';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const homeShapeMatches: Same<HomeLayout, HomePreferences> = true;
void homeShapeMatches;

export interface HomePreferencesApi {
  /** `undefined` while reading. */
  home: HomeLayout | null | undefined;
  /** `false` after a failed read. */
  editable: boolean;
  save: (next: HomeLayout | null) => Promise<void>;
}

export interface PreferenceApi<K extends keyof UserPreferences> {
  /** `undefined` while reading; `null` when not set or after a failed read. */
  value: UserPreferences[K] | undefined;
  /** `false` after a failed read. */
  editable: boolean;
  save: (next: UserPreferences[K]) => Promise<void>;
}

// Saves for one user go out one at a time, whichever key they change, in the order made.
const tails = new WeakMap<QueryClient, Map<string, Promise<void>>>();

function tailsOf(client: QueryClient): Map<string, Promise<void>> {
  let found = tails.get(client);
  if (!found) {
    found = new Map();
    tails.set(client, found);
  }
  return found;
}

/**
 * One key of the user's preferences. A save shows at once, goes to the server
 * after the user's earlier saves of any key, and a failure puts back what the server last confirmed
 * for that key. An answer updates only its own key, so a save of another key still under way keeps
 * its value.
 * Setting query data keeps the optimistic object when the answer has the same content, so a
 * screen's `JSON.stringify` comparison still sees its own value.
 */
export function usePreference<K extends keyof UserPreferences>(
  userKey: string | null,
  name: K,
): PreferenceApi<K> {
  const queryClient = useQueryClient();
  const key = ['auth', 'preferences', userKey] as const;
  const query = useQuery({
    queryKey: key,
    enabled: userKey !== null,
    queryFn: async () =>
      (await import('../session/preferences')).preferencesClientFor().read(),
  });
  const issued = useRef(0);
  const inFlight = useRef(0);
  const confirmed = useRef<UserPreferences[K] | null>(null);

  const save = useCallback(
    (next: UserPreferences[K]): Promise<void> => {
      const before = queryClient.getQueryData<UserPreferences>(key);
      if (userKey === null || !before) {
        return Promise.reject(new Error('preferences not loaded'));
      }
      if (inFlight.current === 0) {
        confirmed.current = before[name];
      }
      inFlight.current += 1;
      const mine = (issued.current += 1);
      const put = (value: UserPreferences[K] | null) => {
        const now = queryClient.getQueryData<UserPreferences>(key);
        if (now) {
          queryClient.setQueryData<UserPreferences>(key, { ...now, [name]: value });
        }
      };
      // A read already under way would answer with the value from before this write.
      void queryClient.cancelQueries({ queryKey: key });
      put(next);
      const run = async () => {
        try {
          const { preferencesClientFor } = await import('../session/preferences');
          const answer = await preferencesClientFor().update({ [name]: next });
          confirmed.current = answer[name];
          if (mine === issued.current) {
            put(answer[name]);
          }
        } catch (error) {
          if (mine === issued.current) {
            put(confirmed.current);
          }
          throw error;
        } finally {
          inFlight.current -= 1;
        }
      };
      const queue = tailsOf(queryClient);
      const result = (queue.get(userKey) ?? Promise.resolve()).then(run);
      queue.set(
        userKey,
        result.catch(() => undefined),
      );
      return result;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key is derived from userKey, which is listed
    [queryClient, userKey, name],
  );

  // A failed refetch keeps the answer already held.
  const failed = query.isError && query.data === undefined;
  return {
    value: failed ? null : query.data === undefined ? undefined : query.data[name],
    editable: !failed,
    save,
  };
}

/** My Home's saved layout. */
export function useHomePreferences(userKey: string | null): HomePreferencesApi {
  const { value, editable, save } = usePreference(userKey, 'home');
  return { home: value, editable, save };
}
