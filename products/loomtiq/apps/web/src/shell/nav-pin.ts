import { readMedia, type LayoutPatch } from '@loomtiq/ui/shell';

export const NAV_PIN_KEY = 'loomtiq.shell.navCollapsed';

/**
 * The first layout: the fold from the old navigation pin when one is set, otherwise folded below
 * 1600px; and dark when the operating system is. It applies only while no layout is stored, and
 * the provider stores it at once, so it seeds once. The pin is only read, never written.
 */
export function layoutFromPin(
  storage: Pick<Storage, 'getItem'> | null = safeLocal(),
  wide: boolean = readMedia('(min-width: 1600px)'),
  dark: boolean = readMedia('(prefers-color-scheme: dark)'),
): LayoutPatch {
  let pin: string | null = null;
  try {
    pin = storage?.getItem(NAV_PIN_KEY) ?? null;
  } catch {
    // Blocked storage: fall back to the viewport.
  }
  const collapsed = pin === 'true' ? true : pin === 'false' ? false : !wide;
  // Light is the default, so it is left out and the first layout still counts as Classic.
  return dark ? { collapsed, theme: 'dark' } : { collapsed };
}

function safeLocal(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}
