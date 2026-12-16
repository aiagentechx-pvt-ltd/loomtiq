import { Button, ConfigProvider, Dropdown, Flex, Menu, theme, Typography } from 'antd';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import type { MessageKey } from '../../../i18n/en';
import { useMessages, useUiKit } from '../../../provider/use-ui';
import { shellMetrics } from '../../../theme/shell-metrics';
import { shellRegionThemes } from '../../../theme/themes';
import { navScreenMenuLabel } from '../../nav-count';
import type { NavLink } from '../../nav-types';
import { IconChevronDown } from '../../glyphs';
import { moduleScreens } from '../nav-model';
import type { NavPartProps } from './types';

const insideNav = (node: HTMLElement) => node.closest('nav') ?? document.body;

/** A row under the header, across the column, on the page surface. */
function Strip({
  labelKey,
  vertical = false,
  onKeyDown,
  children,
}: {
  labelKey: MessageKey;
  vertical?: boolean;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  children: ReactNode;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const { colorScheme } = useUiKit();
  return (
    <Flex
      component="nav"
      aria-label={t(labelKey)}
      onKeyDown={onKeyDown}
      className="lq-frame-module-bar"
      vertical={vertical}
      align={vertical ? 'stretch' : 'center'}
      gap={vertical ? 0 : token.sizeLG - shellMetrics.moduleTabPadding}
      style={{
        flex: 'none',
        position: 'relative',
        padding: `0 ${token.sizeLG}px`,
        background: token.colorBgContainer,
        borderBottom: `${token.lineWidth}px solid ${token.colorBorderSecondary}`,
      }}
    >
      <ConfigProvider theme={shellRegionThemes(colorScheme).moduleBar}>{children}</ConfigProvider>
    </Flex>
  );
}

function useScreenItem(selectedKey: string | undefined) {
  const t = useMessages();
  return (link: NavLink) => ({
    key: link.key,
    label: navScreenMenuLabel(link, t),
    'aria-current': link.key === selectedKey ? ('page' as const) : undefined,
  });
}

/** The module's sections in a row, each a menu of its screens. A module with no sections lists its screens. */
export function StripMenus({ nav, selectedKey, onPick }: NavPartProps) {
  const t = useMessages();
  const screenItem = useScreenItem(selectedKey);
  const [openKeys, setOpenKeys] = useState<string[]>([]);
  if (!nav.module) {
    return null;
  }
  const grouped = nav.sections.length > 0;
  const items = grouped
    ? nav.sections.map((section) => ({
        key: `section:${section.key}`,
        label: t(section.labelKey),
        children: section.links.map(screenItem),
      }))
    : nav.module.links.map(screenItem);
  return (
    <Strip
      labelKey={grouped ? 'shell.nav.sections' : 'shell.nav.screens'}
      // Escape closes an open section's menu, with focus on its title, and goes no further: the
      // shell's own Escape shortcut would move focus to the page.
      onKeyDown={(event) => {
        if (event.key === 'Escape' && openKeys.length > 0) {
          event.stopPropagation();
          const title = event.currentTarget.querySelector<HTMLElement>('[aria-expanded="true"]');
          setOpenKeys([]);
          title?.focus();
        }
      }}
    >
      <Typography.Text strong>{t(nav.module.labelKey)}</Typography.Text>
      <Menu
        mode="horizontal"
        // A section folded into the overflow menu could not open its own menu, so the row wraps.
        disabledOverflow
        triggerSubMenuAction="click"
        getPopupContainer={insideNav}
        openKeys={openKeys}
        onOpenChange={setOpenKeys}
        selectedKeys={selectedKey ? [selectedKey] : []}
        onClick={({ key }) => {
          setOpenKeys([]);
          onPick(key);
        }}
        items={items}
        style={{ flex: 1, minWidth: 0, flexWrap: 'wrap', borderBottom: 0 }}
      />
    </Strip>
  );
}

/** Two rows: the module's sections, then the screens of the current section. */
export function StripTabs({ nav, selectedKey, onPick }: NavPartProps) {
  const t = useMessages();
  const screenItem = useScreenItem(selectedKey);
  if (!nav.module) {
    return null;
  }
  const grouped = nav.sections.length > 0;
  const rowStyle = { minWidth: 0, borderBottom: 0 };
  return (
    <Strip labelKey={grouped ? 'shell.nav.sections' : 'shell.nav.screens'} vertical>
      {grouped ? (
        <Menu
          mode="horizontal"
          aria-label={t('shell.nav.sections')}
          selectedKeys={nav.selectedSection ? [nav.selectedSection] : []}
          onClick={({ key }) => onPick(nav.sections.find((s) => s.key === key)?.links[0]?.key)}
          items={nav.sections.map((section) => ({ key: section.key, label: t(section.labelKey) }))}
          style={rowStyle}
        />
      ) : null}
      <Menu
        mode="horizontal"
        aria-label={t('shell.nav.screens')}
        selectedKeys={selectedKey ? [selectedKey] : []}
        onClick={({ key }) => onPick(key)}
        items={nav.screens.map(screenItem)}
        style={grouped ? { ...rowStyle, borderTop: 0 } : rowStyle}
      />
    </Strip>
  );
}

interface CrumbProps {
  labelKey: MessageKey;
  name: string;
  current?: boolean;
  items: { key: string; label: string; current: boolean }[];
  onPick(key: string): void;
}

/** One step of the trail: a button naming where you are, with a menu of the places beside it. */
function Crumb({ labelKey, name, current = false, items, onPick }: CrumbProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  return (
    <Dropdown
      trigger={['click']}
      autoFocus
      getPopupContainer={insideNav}
      menu={{
        selectable: true,
        selectedKeys: items.filter((item) => item.current).map((item) => item.key),
        onClick: ({ key }) => onPick(key),
        items: items.map((item) => ({
          key: item.key,
          label: item.label,
          'aria-current': item.current ? (current ? ('page' as const) : ('true' as const)) : undefined,
        })),
      }}
    >
      <Button
        type="text"
        size="small"
        aria-label={t(labelKey, { name })}
        aria-haspopup="menu"
        style={current ? { fontWeight: token.fontWeightStrong } : undefined}
      >
        {name}
        <IconChevronDown />
      </Button>
    </Dropdown>
  );
}

/** The module, section and screen you are on, each a menu of the others at that level. */
export function StripCrumb({ nav, selectedKey, onPick }: NavPartProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  const { module } = nav;
  if (!module) {
    return null;
  }
  const section = nav.sections.find((entry) => entry.key === nav.selectedSection);
  const screen = nav.screens.find((link) => link.key === selectedKey) ?? nav.screens[0];
  const separator = (
    <Typography.Text type="secondary" aria-hidden="true">
      /
    </Typography.Text>
  );
  return (
    <Strip labelKey="shell.nav.crumb">
      <Flex
        component="ol"
        align="center"
        gap={token.sizeXXS}
        style={{
          margin: 0,
          padding: 0,
          listStyle: 'none',
          minHeight: shellMetrics.moduleBarHeight,
        }}
      >
        <li>
          <Crumb
            labelKey="shell.nav.module"
            name={t(module.labelKey)}
            items={nav.modules.map((entry) => ({
              key: entry.key,
              label: t(entry.labelKey),
              current: entry.key === module.key,
            }))}
            onPick={(key) => {
              const target = nav.modules.find((entry) => entry.key === key);
              onPick(target ? moduleScreens(target)[0]?.key : undefined);
            }}
          />
        </li>
        {section ? (
          <Flex component="li" align="center" gap={token.sizeXXS}>
            {separator}
            <Crumb
              labelKey="shell.nav.section"
              name={t(section.labelKey)}
              items={nav.sections.map((entry) => ({
                key: entry.key,
                label: t(entry.labelKey),
                current: entry.key === section.key,
              }))}
              onPick={(key) => onPick(nav.sections.find((s) => s.key === key)?.links[0]?.key)}
            />
          </Flex>
        ) : null}
        {screen ? (
          <Flex component="li" align="center" gap={token.sizeXXS}>
            {separator}
            <Crumb
              labelKey="shell.nav.screen"
              name={t(screen.labelKey)}
              current
              items={nav.screens.map((link) => ({
                key: link.key,
                label: t(link.labelKey),
                current: link.key === selectedKey,
              }))}
              onPick={onPick}
            />
          </Flex>
        ) : null}
      </Flex>
    </Strip>
  );
}
