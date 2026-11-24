const PREFIX = 'loomtiq.recent.';
export const RECENT_LIMIT = 20;
const ONCE_PER_MS = 60_000;

/**
 * A screen or record the user opened. It stays in this browser only (My Home design, call 3), so
 * it holds no status, which would go stale.
 */
export interface RecentItem {
  /** The browser path that was opened; one item per path. */
  path: string;
  /** The nav link of the screen's route, which says whether the user still holds it. */
  link: string;
  /** The record's name. `null` when the screen itself was opened. */
  label: string | null;
  /** The branch a record was opened in. `null` for a screen, which belongs to no branch. */
  branchId: string | null;
  /** When it was last recorded, an instant. */
  at: string;
}

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isItem(value: unknown): value is RecentItem {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const item = value as Record<string, unknown>;
  return (
    typeof item.path === 'string' &&
    typeof item.link === 'string' &&
    (item.label === null || typeof item.label === 'string') &&
    (item.branchId === null || typeof item.branchId === 'string') &&
    typeof item.at === 'string' &&
    !Number.isNaN(Date.parse(item.at))
  );
}

/** The user's recent items, newest first. `userKey` is the tenant and the user, so no one else's show. */
export function readRecent(userKey: string, storage: Storage | null = localStore()): RecentItem[] {
  try {
    const value = JSON.parse(storage?.getItem(PREFIX + userKey) ?? '[]') as unknown;
    return Array.isArray(value) ? value.filter(isItem).slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

/**
 * Puts an item first and keeps the newest 20. The same path is recorded at most once a minute, so
 * a screen that re-renders or is revisited at once does not rewrite the list.
 */
export function recordRecent(
  userKey: string,
  item: Omit<RecentItem, 'at'>,
  now: Date = new Date(),
  storage: Storage | null = localStore(),
): void {
  const items = readRecent(userKey, storage);
  const before = items.find((entry) => entry.path === item.path);
  if (before) {
    const age = now.getTime() - Date.parse(before.at);
    if (age >= 0 && age < ONCE_PER_MS) {
      return;
    }
  }
  const next = [
    { ...item, at: now.toISOString() },
    ...items.filter((entry) => entry.path !== item.path),
  ].slice(0, RECENT_LIMIT);
  try {
    storage?.setItem(PREFIX + userKey, JSON.stringify(next));
  } catch {
    // Without storage, or with it full, My Home shows no recent items.
  }
}

/** Sign-out: every user's list goes, since the labels can name parties and the browser may be shared. */
export function clearRecent(storage: Storage | null = localStore()): void {
  try {
    if (!storage) {
      return;
    }
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(PREFIX)) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      storage.removeItem(key);
    }
  } catch {
    // Nothing was stored.
  }
}
