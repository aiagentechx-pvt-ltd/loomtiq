import { ConfigProvider, Menu, theme, Typography } from 'antd';
import type { MessageKey } from '../../../i18n/en';
import { useMessages, useUiKit } from '../../../provider/use-ui';
import { shellRegionThemes } from '../../../theme/themes';
import { navScreenAccessibleName, navScreenMenuLabel } from '../../nav-count';
import type { NavLink } from '../../nav-types';
import type { DerivedNav } from '../nav-model';
import { Monogram } from '../monogram';
import type { NavPartProps } from './types';

type Translate = (key: MessageKey) => string;

export interface ScreenMenuProps {
  nav: DerivedNav;
  grouped: boolean;
  collapsed: boolean;
  selectedKey?: string;
  onPick(key: string): void;
}

/** The screens of the current section, or of the whole module grouped by section. */
export function ScreenMenu({ nav, grouped, collapsed, selectedKey, onPick }: ScreenMenuProps) {
  const t = useMessages();
  const { colorScheme } = useUiKit();
  const screenItem = (link: NavLink, translate: Translate) => {
    const name = translate(link.labelKey);
    return {
      key: link.key,
      'aria-current': link.key === selectedKey ? ('page' as const) : undefined,
      icon: collapsed ? <Monogram text={name} /> : undefined,
      label: navScreenMenuLabel(link, translate),
      title: collapsed ? navScreenAccessibleName(link, translate) : undefined,
    };
  };
  const sections = grouped ? nav.module?.sections : undefined;
  const items = sections
    ? sections
        .filter((section) => section.links.length > 0)
        .map((section) => ({
          type: 'group' as const,
          key: `section:${section.key}`,
          label: t(section.labelKey),
          children: section.links.map((link) => screenItem(link, t)),
        }))
    : nav.screens.map((link) => screenItem(link, t));
  return (
    <ConfigProvider theme={shellRegionThemes(colorScheme).screenList}>
      <Menu
        mode="inline"
        inlineCollapsed={collapsed}
        selectedKeys={selectedKey ? [selectedKey] : []}
        onClick={({ key }) => onPick(key)}
        items={items}
        style={{ borderInlineEnd: 0 }}
      />
    </ConfigProvider>
  );
}

/** The current section's name, then its screens. */
export function SideList({ nav, selectedKey, onPick, collapsed }: NavPartProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  const sectionTitle = nav.sections.find((section) => section.key === nav.selectedSection);
  return (
    <>
      {!collapsed && sectionTitle ? (
        <Typography.Text strong style={{ padding: `0 ${token.sizeSM}px ${token.sizeXS}px` }}>
          {t(sectionTitle.labelKey)}
        </Typography.Text>
      ) : null}
      <ScreenMenu
        nav={nav}
        grouped={false}
        collapsed={collapsed}
        selectedKey={selectedKey}
        onPick={onPick}
      />
    </>
  );
}

/** Every section of the module as a group of screens, with no title. */
export function SideGroup({ nav, selectedKey, onPick, collapsed }: NavPartProps) {
  return (
    <ScreenMenu nav={nav} grouped collapsed={collapsed} selectedKey={selectedKey} onPick={onPick} />
  );
}
