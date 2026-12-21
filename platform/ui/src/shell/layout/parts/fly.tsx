import { Button, ConfigProvider, Flex, Menu, theme, Typography } from 'antd';
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useMessages, useUiKit } from '../../../provider/use-ui';
import { shellMetrics } from '../../../theme/shell-metrics';
import { shellRegionThemes } from '../../../theme/themes';
import { navScreenMenuLabel } from '../../nav-count';
import type { NavGroup, NavLink } from '../../nav-types';
import type { DerivedNav } from '../nav-model';
import { ScreenMenu } from './side-list';
import type { NavFly, NavPartProps } from './types';

/** The navigation as seen from one module: its sections and its screens. */
function navFor(nav: DerivedNav, module: NavGroup): DerivedNav {
  const sections = module.sections?.filter((section) => section.links.length > 0);
  return { ...nav, module, sections: sections ?? [], screens: sections ? [] : module.links };
}

function FlyHeading({
  fly,
  module,
  pinControls,
}: {
  fly: NavFly;
  module: NavGroup;
  pinControls: boolean;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  return (
    <Flex
      align="center"
      justify="space-between"
      gap={token.sizeXXS}
      style={{ marginBottom: token.sizeXXS }}
    >
      <Typography.Text
        strong
        style={{ display: 'block', padding: `${token.sizeXXS}px ${token.sizeSM}px` }}
      >
        {t(module.labelKey)}
      </Typography.Text>
      {pinControls ? (
        <Button
          type="link"
          size="small"
          onClick={() => (fly.pinned ? fly.unpin() : fly.pin(module.key))}
        >
          {fly.pinned ? t('shell.nav.collapseFly') : t('shell.nav.keepOpen')}
        </Button>
      ) : null}
    </Flex>
  );
}

/** The floating layer: a named navigation landmark that takes focus when it opens and closes on Escape. */
function FlyPanel({
  fly,
  module,
  style,
  pinControls = false,
  children,
}: {
  fly: NavFly;
  module: NavGroup;
  style: CSSProperties;
  pinControls?: boolean;
  children: ReactNode;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    // Still picture or pointer preview: leave focus where the person is working.
    if (fly.still || fly.byPointer) {
      return;
    }
    const node = panel.current;
    const target =
      node?.querySelector<HTMLElement>('[aria-current="page"]') ??
      node?.querySelector<HTMLElement>('[role="menuitem"]');
    target?.focus();
  }, [fly.still, fly.byPointer, module.key]);
  return (
    <nav
      ref={panel}
      aria-label={t('shell.nav.screens')}
      className="lq-frame-fly"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || fly.pinned) {
          return;
        }
        event.stopPropagation();
        fly.close(true);
      }}
      onPointerEnter={() => fly.holdPreview()}
      onPointerLeave={() => fly.clearPreview()}
      style={{
        position: 'absolute',
        zIndex: token.zIndexPopupBase,
        boxSizing: 'border-box',
        overflow: 'auto',
        padding: `${token.sizeSM}px ${token.sizeXS}px`,
        background: token.colorBgElevated,
        boxShadow: fly.pushes ? undefined : token.boxShadowSecondary,
        borderInlineEnd: fly.pushes
          ? `${token.lineWidth}px solid ${token.colorBorderSecondary}`
          : undefined,
        ...style,
      }}
    >
      <FlyHeading fly={fly} module={module} pinControls={pinControls} />
      {children}
    </nav>
  );
}

function useFlyModule({ nav, fly }: NavPartProps): NavGroup | undefined {
  return fly?.module ? nav.modules.find((module) => module.key === fly.module) : undefined;
}

/** Beside the rail: the module's sections and screens, over the page or pushing it when pinned. */
export function FlySide(props: NavPartProps) {
  const { fly, side, selectedKey, onPick, chrome } = props;
  const module = useFlyModule(props);
  if (!fly || !module) {
    return null;
  }
  const width = chrome?.flyWidth ?? shellMetrics.flyWidth;
  return (
    <FlyPanel
      fly={fly}
      module={module}
      pinControls={chrome?.flyPin === true}
      style={{
        top: 0,
        bottom: 0,
        width,
        [side === 'start' ? 'insetInlineStart' : 'insetInlineEnd']: 0,
      }}
    >
      <ScreenMenu
        nav={navFor(props.nav, module)}
        grouped
        collapsed={false}
        selectedKey={selectedKey}
        onPick={onPick}
      />
    </FlyPanel>
  );
}

/** Under the module row: the module's sections as columns of screens, across the page. */
export function FlyMega(props: NavPartProps) {
  const { fly, selectedKey, onPick } = props;
  const t = useMessages();
  const { token } = theme.useToken();
  const { colorScheme } = useUiKit();
  const module = useFlyModule(props);
  if (!fly || !module) {
    return null;
  }
  const { sections, screens } = navFor(props.nav, module);
  const columns: { key: string; label?: string; links: NavLink[] }[] =
    sections.length > 0
      ? sections.map((section) => ({
          key: section.key,
          label: t(section.labelKey),
          links: section.links,
        }))
      : [{ key: module.key, links: screens }];
  return (
    <FlyPanel
      fly={fly}
      module={module}
      style={{
        top: 0,
        insetInline: 0,
        maxHeight: '70%',
        padding: `${token.sizeSM}px ${token.sizeLG}px`,
      }}
    >
      <ConfigProvider theme={shellRegionThemes(colorScheme).screenList}>
        <Flex wrap gap={token.sizeLG}>
          {columns.map((column) => (
            <Flex key={column.key} vertical style={{ minWidth: shellMetrics.megaColumnWidth }}>
              {column.label ? (
                <Typography.Text
                  type="secondary"
                  style={{ padding: `${token.sizeXS}px ${token.sizeSM}px` }}
                >
                  {column.label}
                </Typography.Text>
              ) : null}
              <Menu
                mode="vertical"
                aria-label={column.label ?? t(module.labelKey)}
                selectedKeys={selectedKey ? [selectedKey] : []}
                onClick={({ key }) => onPick(key)}
                items={column.links.map((link) => ({
                  key: link.key,
                  label: navScreenMenuLabel(link, t),
                  'aria-current': link.key === selectedKey ? ('page' as const) : undefined,
                }))}
                style={{ borderInlineEnd: 0, background: 'transparent' }}
              />
            </Flex>
          ))}
        </Flex>
      </ConfigProvider>
    </FlyPanel>
  );
}
