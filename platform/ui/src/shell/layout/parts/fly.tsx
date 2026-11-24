import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useMessages, useUiKit } from '../../../provider/use-ui';
import { shellMetrics } from '../../../theme/shell-metrics';
import { shellRegionThemes } from '../../../theme/themes';
import type { NavGroup, NavLink } from '../../nav-types';
import type { DerivedNav } from '../nav-model';
import { ScreenMenu } from './side-list';
import type { NavFly, NavPartProps } from './types';

/** The navigation as seen from one module: its sections and its screens. */
function navFor(nav: DerivedNav, module: NavGroup): DerivedNav {
  const sections = module.sections?.filter((section) => section.links.length > 0);
  return { ...nav, module, sections: sections ?? [], screens: sections ? [] : module.links };
}

  fly: NavFly;
  module: NavGroup;
}

/** The floating layer: a named navigation landmark that takes focus when it opens and closes on Escape. */
  const t = useMessages();
  const { token } = theme.useToken();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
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
        }
      }}
      style={{
        position: 'absolute',
        zIndex: token.zIndexPopupBase,
        boxSizing: 'border-box',
        overflow: 'auto',
        padding: `${token.sizeSM}px ${token.sizeXS}px`,
        background: token.colorBgElevated,
        ...style,
      }}
    >
      {children}
    </nav>
  );
}

function useFlyModule({ nav, fly }: NavPartProps): NavGroup | undefined {
  return fly?.module ? nav.modules.find((module) => module.key === fly.module) : undefined;
}

export function FlySide(props: NavPartProps) {
  const module = useFlyModule(props);
  if (!fly || !module) {
    return null;
  }
  return (
    <FlyPanel
      fly={fly}
      module={module}
      style={{
        top: 0,
        bottom: 0,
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
                  label: t(link.labelKey),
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
