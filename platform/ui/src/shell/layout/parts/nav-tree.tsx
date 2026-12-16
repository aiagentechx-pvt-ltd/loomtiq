import { Menu, theme } from 'antd';
import { useEffect, useState, type ReactNode } from 'react';
import { useMessages } from '../../../provider/use-ui';
import type { MessageKey } from '../../../i18n/en';
import { navScreenMenuLabel } from '../../nav-count';
import type { NavLink } from '../../nav-types';
import { moduleIcons } from '../../glyphs';
import { Monogram } from '../monogram';
import type { DerivedNav } from '../nav-model';

const moduleKey = (key: string) => `module:${key}`;

export interface NavTreeProps {
  nav: DerivedNav;
  selectedKey?: string;
  onPick(key: string): void;
  collapsed?: boolean;
  /** The chrome sets on a dark background draw the tree in antd's dark menu theme. */
  menuTheme?: 'light' | 'dark';
  /** Where a folded tree opens its module menus. They stay inside the region by default. */
  popupContainer?: (node: HTMLElement) => HTMLElement;
}

/** The current screen and its module are told apart by weight as well as colour. */
function Strong({ children }: { children: string }) {
  const { token } = theme.useToken();
  return <span style={{ fontWeight: token.fontWeightStrong }}>{children}</span>;
}

function navTreeScreenItem(
  link: NavLink,
  selectedKey: string | undefined,
  translate: (key: MessageKey) => string,
) {
  const plain = translate(link.labelKey);
  const hasCount = link.count !== undefined && link.count > 0;
  const selected = link.key === selectedKey;
  let label: ReactNode;
  if (hasCount) {
    label = navScreenMenuLabel(link, translate, { emphasizeName: selected });
  } else if (selected) {
    label = <Strong>{plain}</Strong>;
  } else {
    label = plain;
  }
  return {
    key: link.key,
    label,
    'aria-current': link.key === selectedKey ? ('page' as const) : undefined,
  };
}

/**
 * Every module as a branch that opens on its sections and screens. One branch is open at a time,
 * so the list stays short: the current module to start with.
 */
export function NavTree({
  nav,
  selectedKey,
  onPick,
  collapsed = false,
  menuTheme = 'light',
  popupContainer,
}: NavTreeProps) {
  const t = useMessages();
  const current = nav.module?.key;
  const [openKeys, setOpenKeys] = useState<string[]>(current ? [moduleKey(current)] : []);
  // When the selection moves to another module, that module opens in place of the open one.
  useEffect(() => {
    if (current) {
      setOpenKeys([moduleKey(current)]);
    }
  }, [current]);
  const screenItem = (link: NavLink) => navTreeScreenItem(link, selectedKey, t);
  const items = nav.modules.map((module) => {
    const label = t(module.labelKey);
    const Icon = module.iconKey ? moduleIcons[module.iconKey] : undefined;
    const sections = module.sections?.filter((section) => section.links.length > 0);
    return {
      key: moduleKey(module.key),
      label: module.key === current ? <Strong>{label}</Strong> : label,
      // A wrapper takes antd's icon class and gap, which the line glyphs do not accept.
      icon: (
        <span aria-hidden="true" style={{ display: 'inline-flex' }}>
          {Icon ? <Icon /> : <Monogram text={label} />}
        </span>
      ),
      children: sections
        ? sections.map((section) => ({
            type: 'group' as const,
            key: `section:${module.key}:${section.key}`,
            label: t(section.labelKey),
            children: section.links.map(screenItem),
          }))
        : module.links.map(screenItem),
    };
  });
  return (
    <Menu
      mode="inline"
      theme={menuTheme}
      inlineCollapsed={collapsed}
      // antd lists the branch just opened last.
      {...(collapsed ? {} : { openKeys, onOpenChange: (keys) => setOpenKeys(keys.slice(-1)) })}
      selectedKeys={selectedKey ? [selectedKey] : []}
      onClick={({ key }) => onPick(key)}
      getPopupContainer={popupContainer ?? ((node) => node.parentElement ?? document.body)}
      items={items}
      style={{ borderInlineEnd: 0, background: 'transparent' }}
    />
  );
}
