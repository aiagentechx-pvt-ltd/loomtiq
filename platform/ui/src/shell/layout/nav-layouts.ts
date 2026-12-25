import type { MessageKey } from '../../i18n/en';
import { defaultLayout, type NavLayoutId } from './config';
import type { NavPartRegistry } from './parts/types';
import { shellMetrics } from '../../theme/shell-metrics';

export type NavRegion = 'top' | 'strip' | 'rail' | 'side' | 'fly' | 'title';
export type NavPartId =
  | 'rail'
  | 'top-row'
  | 'top-switcher'
  | 'menu-button'
  | 'strip-bar'
  | 'strip-menus'
  | 'strip-tabs'
  | 'strip-crumb'
  | 'side-list'
  | 'side-group'
  | 'side-tree'
  | 'fly-side'
  | 'fly-mega'
  | 'title-menu';

/**
 * Measures and behaviour a row carries so parts and the frame never compare a layout id
 * (ADR-0018 §5). Absent fields mean the shared `shellMetrics` defaults and click-toggle fly.
 */
export interface NavLayoutChrome {
  railIconsWidth?: number;
  flyWidth?: number;
  railItemMinHeight?: number;
  /** Item height when the viewport is below 1280 px. */
  railItemMinHeightFolded?: number;
  railMarkerWidth?: number;
  railGlyphSize?: number;
  /** The rail of icons stands beside the header, from the top of the window. */
  railFullHeight?: boolean;
  /** Product mark at the top of the rail as the home link; fixed modules leave the rail. */
  railHomeMark?: boolean;
  /**
   * Hover and focus open the fly after a short delay; Escape closes an unpinned panel; Keep open
   * / Collapse; a pinned panel pushes the page on a wide screen.
   */
  flyPin?: boolean;
}

export interface NavLayout {
  id: NavLayoutId;
  nameKey: MessageKey;
  regions: Partial<Record<NavRegion, NavPartId>>;
  chrome?: NavLayoutChrome;
}

export const navLayouts: readonly NavLayout[] = [
  { id: 'L', nameKey: 'shell.layout.nav.L', regions: { strip: 'strip-menus', rail: 'rail' } },
  {
    id: 'A',
    nameKey: 'shell.layout.nav.A',
    regions: { strip: 'strip-bar', rail: 'rail', side: 'side-list' },
  },
  { id: 'B', nameKey: 'shell.layout.nav.B', regions: { rail: 'rail', side: 'side-group' } },
  { id: 'C', nameKey: 'shell.layout.nav.C', regions: { side: 'side-tree' } },
  { id: 'D', nameKey: 'shell.layout.nav.D', regions: { top: 'top-row', side: 'side-group' } },
  { id: 'E', nameKey: 'shell.layout.nav.E', regions: { top: 'top-row', fly: 'fly-mega' } },
  { id: 'F', nameKey: 'shell.layout.nav.F', regions: { top: 'top-switcher', strip: 'strip-tabs' } },
  {
    id: 'G',
    nameKey: 'shell.layout.nav.G',
    regions: { rail: 'rail', fly: 'fly-side' },
    chrome: {
      railIconsWidth: 68,
      flyWidth: 244,
      railItemMinHeight: 48,
      railItemMinHeightFolded: 52,
      railMarkerWidth: 4,
      railGlyphSize: shellMetrics.glyphSizeLarge,
      railFullHeight: true,
      railHomeMark: true,
      flyPin: true,
    },
  },
  { id: 'H', nameKey: 'shell.layout.nav.H', regions: { strip: 'strip-crumb' } },
  { id: 'J', nameKey: 'shell.layout.nav.J', regions: { title: 'title-menu' } },
  { id: 'K', nameKey: 'shell.layout.nav.K', regions: { top: 'menu-button' } },
];

/** Parts that list screens on the page by themselves. The side fly-out does too, from the rail. */
const screenParts: ReadonlySet<NavPartId> = new Set([
  'side-list',
  'side-group',
  'side-tree',
  'strip-menus',
  'strip-tabs',
  'strip-crumb',
  'fly-mega',
  'title-menu',
]);

/**
 * Whether the row reaches every screen without the navigation drawer, on a wide screen. When it
 * does not, the drawer lists screens as well as modules.
 */
export function showsScreens(layout: NavLayout, railShown: boolean): boolean {
  return Object.values(layout.regions).some(
    (part) => screenParts.has(part) || (part === 'fly-side' && railShown),
  );
}

/** Whether a region of the row holds the part. */
export function hasPart(layout: NavLayout, part: NavPartId): boolean {
  return Object.values(layout.regions).includes(part);
}

export function isAvailable(layout: NavLayout, parts: NavPartRegistry): boolean {
  return Object.values(layout.regions).every((part) => parts[part] !== undefined);
}

/** The row for `id`, or the default layout's row when `id`'s row is not available. */
export function resolveNavLayout(id: NavLayoutId, parts: NavPartRegistry): NavLayout {
  const row = navLayouts.find((layout) => layout.id === id);
  if (row && isAvailable(row, parts)) {
    return row;
  }
  const fallback = navLayouts.find((layout) => layout.id === defaultLayout.nav);
  if (!fallback) {
    throw new Error(`no layout row for ${defaultLayout.nav}`);
  }
  return fallback;
}
