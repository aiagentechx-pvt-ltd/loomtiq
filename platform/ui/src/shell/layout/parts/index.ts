import { lazyPart } from './lazy';
import { MenuButton } from './menu-button';
import { RailPart } from './rail';
import { SideGroup, SideList } from './side-list';
import { StripBar } from './strip-bar';
import { SideTree } from './tree-parts';
import type { NavPartRegistry } from './types';

export { preloadNavParts } from './lazy';

export const navParts: NavPartRegistry = {
  rail: RailPart,
  'strip-bar': StripBar,
  'side-list': SideList,
  'side-group': SideGroup,
  'menu-button': MenuButton,
  'strip-menus': lazyPart('StripMenus'),
  'strip-tabs': lazyPart('StripTabs'),
  'strip-crumb': lazyPart('StripCrumb'),
  'side-tree': SideTree,
  'top-row': lazyPart('TopRow'),
  'top-switcher': lazyPart('TopSwitcher'),
  'fly-side': lazyPart('FlySide'),
  'fly-mega': lazyPart('FlyMega'),
  'title-menu': lazyPart('TitleMenu'),
};
