// zod/mini, not zod: the layout loads with the sign-in page, and full zod would add ~87 kB to it.
import { z } from 'zod/mini';
import type { MessageKey } from '../../i18n/en';
import { chromeColourIds, type ChromeColour, type Density } from '../../theme/palette';

export const navLayoutIds = ['L', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K'] as const;
export type NavLayoutId = (typeof navLayoutIds)[number];
export type { ChromeColour };

/** The whole shell layout as one serialisable object (ADR-0015, ADR-0018). */
export type LayoutConfig = {
  topColour: ChromeColour;
  rail: 'labels' | 'icons' | 'hidden';
  railColour: ChromeColour;
  nav: NavLayoutId;
  /** A row of the screens opened this session, under the header. Any layout can show it. */
  tabs: boolean;
  navSide: 'start' | 'end';
  collapsed: boolean;
  /**
   * Whether the fly-out panel stays open (Keep open). Default false. A layout saved without this
   * field still loads: merge fills it from the default (ADR-0015).
   */
  navPinned: boolean;
  resizable: boolean;
  siderWidth: number;
  aside: { mode: 'push' | 'overlay'; width: number; open: boolean };
  pageChrome: 'shell' | 'page';
  statusBar: boolean;
  /** `system` follows the operating system's `prefers-color-scheme`, live. */
  theme: 'light' | 'dark' | 'system';
  density: Density;
};

export const siderWidthRange = { min: 184, max: 400 } as const;
export const asideWidthRange = { min: 280, max: 640 } as const;

export const layoutSchema: z.ZodMiniType<LayoutConfig> = z.object({
  topColour: z.enum(chromeColourIds),
  rail: z.enum(['labels', 'icons', 'hidden']),
  railColour: z.enum(chromeColourIds),
  nav: z.enum(navLayoutIds),
  tabs: z.boolean(),
  navSide: z.enum(['start', 'end']),
  collapsed: z.boolean(),
  navPinned: z.boolean(),
  resizable: z.boolean(),
  siderWidth: z.number().check(z.gte(siderWidthRange.min), z.lte(siderWidthRange.max)),
  aside: z.object({
    mode: z.enum(['push', 'overlay']),
    width: z.number().check(z.gte(asideWidthRange.min), z.lte(asideWidthRange.max)),
    open: z.boolean(),
  }),
  pageChrome: z.enum(['shell', 'page']),
  statusBar: z.boolean(),
  theme: z.enum(['light', 'dark', 'system']),
  density: z.enum(['compact', 'comfortable', 'spacious', 'floor']),
});

/**
 * One frame (ADR-0015, amendment of 4 Dec 2026): a narrow teal icon rail whose module panels fly
 * out, under a teal top bar, with tabs.
 */
export const defaultLayout: LayoutConfig = {
  topColour: 'teal',
  rail: 'icons',
  railColour: 'teal',
  nav: 'G',
  tabs: true,
  navSide: 'start',
  collapsed: false,
  navPinned: false,
  resizable: true,
  siderWidth: 240,
  aside: { mode: 'push', width: 360, open: false },
  pageChrome: 'shell',
  statusBar: true,
  theme: 'light',
  density: 'compact',
};

export type LayoutPatch = Omit<Partial<LayoutConfig>, 'aside'> & {
  aside?: Partial<LayoutConfig['aside']>;
};

function clamp(value: number, range: { min: number; max: number }): number {
  return Math.min(range.max, Math.max(range.min, value));
}

/** Drops undefined and non-finite numbers so they cannot overwrite a valid value. */
function usable<T extends object>(patch: T | undefined): Partial<T> {
  return Object.fromEntries(
    Object.entries(patch ?? {}).filter(
      ([, value]) => value !== undefined && !(typeof value === 'number' && !Number.isFinite(value)),
    ),
  ) as Partial<T>;
}

export function mergeLayout(base: LayoutConfig, patch: LayoutPatch): LayoutConfig {
  const { aside, ...flat } = patch;
  const merged: LayoutConfig = {
    ...base,
    ...usable(flat),
    aside: { ...base.aside, ...usable(aside) },
  };
  return {
    ...merged,
    siderWidth: clamp(merged.siderWidth, siderWidthRange),
    aside: { ...merged.aside, width: clamp(merged.aside.width, asideWidthRange) },
  };
}

export type PresetKey = 'default' | 'classic' | 'compact' | 'light' | 'focus';

export const layoutPresets: readonly {
  key: PresetKey;
  nameKey: MessageKey;
  patch: LayoutPatch;
}[] = [
  {
    key: 'default',
    nameKey: 'shell.layout.preset.default',
    patch: {
      nav: 'G',
      tabs: true,
      rail: 'icons',
      navSide: 'start',
      topColour: 'teal',
      railColour: 'teal',
      density: 'compact',
    },
  },
  {
    key: 'classic',
    nameKey: 'shell.layout.preset.classic',
    patch: {
      nav: 'A',
      tabs: false,
      rail: 'labels',
      navSide: 'start',
      topColour: 'teal',
      railColour: 'teal',
      density: 'comfortable',
    },
  },
  {
    key: 'compact',
    nameKey: 'shell.layout.preset.compact',
    patch: {
      nav: 'B',
      tabs: false,
      rail: 'icons',
      navSide: 'start',
      topColour: 'teal',
      railColour: 'teal',
      density: 'compact',
    },
  },
  {
    key: 'light',
    nameKey: 'shell.layout.preset.light',
    patch: {
      nav: 'A',
      tabs: false,
      rail: 'labels',
      navSide: 'start',
      topColour: 'cloud',
      railColour: 'cloud',
      density: 'comfortable',
    },
  },
  {
    key: 'focus',
    nameKey: 'shell.layout.preset.focus',
    patch: {
      nav: 'K',
      tabs: false,
      rail: 'hidden',
      navSide: 'start',
      topColour: 'cloud',
      railColour: 'cloud',
      density: 'comfortable',
    },
  },
];

/** The first preset whose patch the config matches field for field, or null. Other fields do not count. */
export function activePreset(config: LayoutConfig): PresetKey | null {
  const matches = ({ aside, ...flat }: LayoutPatch) =>
    Object.entries(flat).every(([field, value]) => config[field as keyof LayoutConfig] === value) &&
    Object.entries(aside ?? {}).every(
      ([field, value]) => config.aside[field as keyof LayoutConfig['aside']] === value,
    );
  return layoutPresets.find((preset) => matches(preset.patch))?.key ?? null;
}
