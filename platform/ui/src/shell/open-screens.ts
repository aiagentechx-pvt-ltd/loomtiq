/** The key of My Home. It is always the first tab when the navigation has it, and has no close button. */
export const homeScreenKey = 'my-home';

export const OPEN_SCREENS_KEY = 'loomtiq.openScreens.v1';

/** Opens a screen at the end of the list. A screen already open keeps its place. */
export function openScreen(list: readonly string[], key: string): readonly string[] {
  return list.includes(key) ? list : [...list, key];
}

/** Closes a screen. My Home and a screen that is not open leave the list as it is. */
export function closeScreen(list: readonly string[], key: string): readonly string[] {
  return key === homeScreenKey || !list.includes(key)
    ? list
    : list.filter((entry) => entry !== key);
}

/** The screen to move to when `key` closes: the one after it, else the one before it. */
export function neighbourKey(list: readonly string[], key: string): string | undefined {
  const index = list.indexOf(key);
  return index < 0 ? undefined : (list[index + 1] ?? list[index - 1]);
}

/** Stored text is untrusted: anything that is not a list of strings reads as empty. */
export function readOpenScreens(storage?: Pick<Storage, 'getItem'>): readonly string[] {
  try {
    const raw = (storage ?? window.sessionStorage).getItem(OPEN_SCREENS_KEY);
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return [
      ...new Set(
        parsed.filter((entry): entry is string => typeof entry === 'string' && entry !== ''),
      ),
    ];
  } catch {
    return [];
  }
}

export function writeOpenScreens(
  list: readonly string[],
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    (storage ?? window.sessionStorage).setItem(OPEN_SCREENS_KEY, JSON.stringify(list));
  } catch {
    // Storage that is full or blocked: the tabs still work for this page load.
  }
}
