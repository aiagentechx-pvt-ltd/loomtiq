import {
  defaultLayout,
  layoutSchema,
  mergeLayout,
  type LayoutConfig,
  type LayoutPatch,
} from './config';

export const LAYOUT_STORAGE_KEY = 'loomtiq.layout.v4';
const V3_STORAGE_KEY = 'loomtiq.layout.v3';

export type StoredLayout = { config: LayoutConfig };

const fallback = (): StoredLayout => ({ config: defaultLayout });

/**
 * The frame a stored layout was saved on: the default before ADR-0015. A field the stored value
 * lacks is filled from it, so a saved layout keeps the look it had.
 */
const storedBase: LayoutConfig = {
  ...defaultLayout,
  nav: 'A',
  rail: 'labels',
  tabs: false,
  topColour: 'ink',
  railColour: 'ink',
  siderWidth: 232,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** v3 stored `moduleNav` and `tone`; any other value of either is dropped so `storedBase` fills in. */
function migrateV3(config: Record<string, unknown>): Record<string, unknown> {
  const { moduleNav, tone, ...rest } = config;
  const nav = moduleNav === 'bar' ? 'A' : moduleNav === 'panel' ? 'B' : undefined;
  const railColour = tone === 'ink' ? 'ink' : tone === 'light' ? 'cloud' : undefined;
  return { ...rest, ...(nav && { nav }), ...(railColour && { railColour }) };
}

/** A stored value is untrusted: any failure yields the defaults. */
export function loadLayout(storage?: Pick<Storage, 'getItem'>): StoredLayout {
  try {
    const source = storage ?? window.localStorage;
    const current = source.getItem(LAYOUT_STORAGE_KEY);
    const raw = current ?? source.getItem(V3_STORAGE_KEY);
    if (raw === null) {
      return fallback();
    }
    const stored: unknown = JSON.parse(raw);
    if (!isRecord(stored)) {
      return fallback();
    }
    const storedConfig = isRecord(stored['config']) ? stored['config'] : {};
    const partial = current === null ? migrateV3(storedConfig) : storedConfig;
    const aside = isRecord(partial['aside']) ? partial['aside'] : {};
    // A width out of range is clamped, so it does not cost the rest of the layout. A width that
    // is not a number is left for the schema to reject.
    const numeric = (value: unknown) => value === undefined || typeof value === 'number';
    const candidate =
      numeric(partial['siderWidth']) && numeric(aside['width'])
        ? mergeLayout(storedBase, { ...partial, aside } as LayoutPatch)
        : { ...storedBase, ...partial, aside: { ...storedBase.aside, ...aside } };
    const parsed = layoutSchema.safeParse(candidate);
    if (!parsed.success) {
      return fallback();
    }
    return { config: parsed.data };
  } catch {
    return fallback();
  }
}

/** Whether any layout value is stored, valid or not. Storage that cannot be read counts as stored. */
export function hasStoredLayout(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    const source = storage ?? window.localStorage;
    return source.getItem(LAYOUT_STORAGE_KEY) !== null || source.getItem(V3_STORAGE_KEY) !== null;
  } catch {
    return true;
  }
}

export function saveLayout(value: StoredLayout, storage?: Pick<Storage, 'setItem'>): void {
  try {
    (storage ?? window.localStorage).setItem(LAYOUT_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Private mode or a full quota: the layout still works for this session.
  }
}
