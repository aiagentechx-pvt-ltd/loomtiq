import { Button, theme, Tooltip } from 'antd';
import type { CSSProperties, ReactNode } from 'react';
import { useMessages } from '../../../provider/use-ui';
import { shellMetrics } from '../../../theme/shell-metrics';
import { BrandMark, IconMore, moduleIcons } from '../../glyphs';
import { moduleNavCount, NavCountBadge, navModuleWaitingText } from '../../nav-count';
import type { NavGroup } from '../../nav-types';
import { homeScreenKey } from '../../open-screens';
import { moduleScreens } from '../nav-model';
import { Monogram } from '../monogram';
import type { NavFly, NavPartProps } from './types';

export function railWidthStyle(rail: 'labels' | 'icons', iconsWidth: number): CSSProperties {
  if (rail === 'labels') {
    return {
      width: 'max-content',
      minWidth: shellMetrics.railWidth,
      maxWidth: shellMetrics.railMaxWidth,
    };
  }
  return { width: iconsWidth };
}

function railModules(
  nav: NavPartProps['nav'],
  railKeys: NavPartProps['railKeys'],
  hideFixed: boolean,
): NavGroup[] {
  const listed = railKeys
    ? nav.modules.filter((module) => module.fixed || railKeys.includes(module.key))
    : nav.modules;
  return hideFixed ? listed.filter((module) => !module.fixed) : listed;
}

function moduleIcon(module: NavGroup, label: string): ReactNode {
  const Icon = module.iconKey ? moduleIcons[module.iconKey] : undefined;
  return Icon ? <Icon /> : <Monogram text={label} />;
}

export function railItemStyle(options: {
  token: ReturnType<typeof theme.useToken>['token'];
  itemMinHeight: number;
  onPage: boolean;
  current: boolean;
}): CSSProperties {
  const { token, itemMinHeight, onPage, current } = options;
  return {
    position: 'relative',
    flexDirection: 'column',
    gap: token.sizeXXS,
    height: 'auto',
    border: 0,
    minHeight: itemMinHeight,
    padding: `${token.sizeXS}px 2px`,
    lineHeight: 1.2,
    color: onPage ? token.colorText : token.colorTextSecondary,
    ...(current
      ? {
          background: token.colorBgTextHover,
          color: onPage ? token.colorPrimary : 'var(--lq-chrome-current)',
        }
      : {}),
  };
}

function CurrentMarker({
  side,
  onPage,
  markerWidth,
}: {
  side: NavPartProps['side'];
  onPage: boolean;
  markerWidth: number;
}) {
  const { token } = theme.useToken();
  return (
    <span
      aria-hidden="true"
      style={{
        position: 'absolute',
        top: shellMetrics.railMarkerInset,
        bottom: shellMetrics.railMarkerInset,
        insetInlineStart: side === 'start' ? -shellMetrics.railPaddingInline : 'auto',
        insetInlineEnd: side === 'end' ? -shellMetrics.railPaddingInline : 'auto',
        width: markerWidth,
        borderRadius:
          side === 'start'
            ? `0 ${markerWidth}px ${markerWidth}px 0`
            : `${markerWidth}px 0 0 ${markerWidth}px`,
        background: onPage ? token.colorPrimary : 'var(--lq-chrome-marker)',
      }}
    />
  );
}

/** Product mark at the top of layout G's rail; navigates home. */
function HomeMarkButton({
  current,
  onPage,
  itemMinHeight,
  onPick,
}: {
  current: boolean;
  onPage: boolean;
  itemMinHeight: number;
  onPick: () => void;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  return (
    <li>
      <Button
        type="text"
        block
        aria-label={t('shell.nav.home')}
        aria-current={current ? 'page' : undefined}
        icon={<BrandMark size={shellMetrics.railMark} />}
        onClick={onPick}
        style={railItemStyle({ token, itemMinHeight, onPage, current })}
      />
    </li>
  );
}

function MoreButton({
  rail,
  onPage,
  itemMinHeight,
  onMore,
}: {
  rail: 'labels' | 'icons';
  onPage: boolean;
  itemMinHeight: number;
  onMore: NonNullable<NavPartProps['onMore']>;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  return (
    <li>
      <Button
        type="text"
        block
        aria-label={rail === 'icons' ? t('nav.more') : undefined}
        icon={<IconMore />}
        aria-haspopup="dialog"
        onClick={(event) => onMore(event.currentTarget)}
        style={railItemStyle({ token, itemMinHeight, onPage, current: false })}
      >
        {rail === 'labels' ? (
          <span
            className="lq-frame-rail-label"
            style={{
              fontSize: shellMetrics.railLabelFontSize,
              fontWeight: 'var(--lq-font-weight-label)',
            }}
          >
            {t('nav.more')}
          </span>
        ) : null}
      </Button>
    </li>
  );
}

function ModuleRailCount({ waitingCount }: { waitingCount: number }) {
  if (waitingCount <= 0) {
    return null;
  }
  return <NavCountBadge count={waitingCount} />;
}

function moduleFlyHandlers(flies: NavFly | undefined, moduleKey: string, onPick: () => void) {
  return {
    onClick: (event: { currentTarget: HTMLElement }) =>
      flies ? flies.toggle(moduleKey, event.currentTarget) : onPick(),
    onPointerEnter: (event: { currentTarget: HTMLElement }) =>
      flies?.preview(moduleKey, event.currentTarget),
    onPointerLeave: () => flies?.clearPreview(),
    onFocus: (event: { currentTarget: HTMLElement }) =>
      flies?.preview(moduleKey, event.currentTarget),
    onBlur: () => flies?.clearPreview(),
  };
}

export function RailItemLabel({ label }: { label: string }) {
  return (
    <span
      className="lq-frame-rail-label"
      style={{
        fontSize: shellMetrics.railLabelFontSize,
        fontWeight: 'var(--lq-font-weight-label)',
        whiteSpace: 'normal',
        overflowWrap: 'anywhere',
      }}
    >
      {label}
    </span>
  );
}

function ModuleItemButton({
  module,
  label,
  current,
  rail,
  side,
  onPage,
  fly,
  itemMinHeight,
  markerWidth,
  onPick,
}: {
  module: NavGroup;
  label: string;
  current: boolean;
  rail: 'labels' | 'icons';
  side: NavPartProps['side'];
  onPage: boolean;
  fly: NavFly | undefined;
  itemMinHeight: number;
  markerWidth: number;
  onPick: () => void;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const waitingCount = moduleNavCount(module);
  // A module with one screen has nothing to fly out: it opens its screen and keeps its tooltip.
  const flies = fly && moduleScreens(module).length > 1 ? fly : undefined;
  const flyProps = flies
    ? { 'aria-haspopup': true as const, 'aria-expanded': flies.module === module.key }
    : {};
  let moduleAria: string | undefined;
  if (waitingCount > 0) {
    moduleAria = navModuleWaitingText(label, waitingCount, t);
  } else if (rail === 'icons') {
    moduleAria = label;
  }
  return (
    <span className={waitingCount > 0 ? 'lq-nav-rail-item' : undefined}>
      <Button
        type="text"
        block
        aria-label={moduleAria}
        aria-current={current ? 'page' : undefined}
        {...flyProps}
        icon={moduleIcon(module, label)}
        {...moduleFlyHandlers(flies, module.key, onPick)}
        style={railItemStyle({ token, itemMinHeight, onPage, current })}
      >
        {rail === 'labels' ? <RailItemLabel label={label} /> : null}
        {current ? <CurrentMarker side={side} onPage={onPage} markerWidth={markerWidth} /> : null}
      </Button>
      <ModuleRailCount waitingCount={waitingCount} />
    </span>
  );
}

function RailModuleItem({
  module,
  label,
  current,
  rail,
  side,
  onPage,
  fly,
  itemMinHeight,
  markerWidth,
  marginTop,
  onPick,
}: {
  module: NavGroup;
  label: string;
  current: boolean;
  rail: 'labels' | 'icons';
  side: NavPartProps['side'];
  onPage: boolean;
  fly: NavFly | undefined;
  itemMinHeight: number;
  markerWidth: number;
  marginTop?: 'auto';
  onPick: () => void;
}) {
  const button = (
    <ModuleItemButton
      module={module}
      label={label}
      current={current}
      rail={rail}
      side={side}
      onPage={onPage}
      fly={fly}
      itemMinHeight={itemMinHeight}
      markerWidth={markerWidth}
      onPick={onPick}
    />
  );
  return (
    <li style={marginTop ? { marginTop } : undefined}>
      {rail === 'icons' ? (
        <Tooltip title={label} placement={side === 'start' ? 'right' : 'left'}>
          {button}
        </Tooltip>
      ) : (
        button
      )}
    </li>
  );
}

type RailItemListProps = Pick<
  NavPartProps,
  | 'nav'
  | 'rail'
  | 'side'
  | 'inDrawer'
  | 'selectedKey'
  | 'onPick'
  | 'railKeys'
  | 'onMore'
  | 'fly'
  | 'chrome'
> & {
  onPage: boolean;
  itemMinHeight: number;
  markerWidth: number;
};

/** Home mark, module buttons and More, inside the rail's list. */
export function RailItemList({
  nav,
  rail,
  side,
  inDrawer,
  onPage,
  selectedKey,
  onPick,
  railKeys,
  onMore,
  fly,
  chrome,
  itemMinHeight,
  markerWidth,
}: RailItemListProps) {
  const t = useMessages();
  const modules = railModules(nav, railKeys, chrome?.railHomeMark === true);
  const firstPinned = modules.findIndex((module) => module.pinned);
  return (
    <>
      {chrome?.railHomeMark && !inDrawer ? (
        <HomeMarkButton
          current={selectedKey === homeScreenKey}
          onPage={onPage}
          itemMinHeight={itemMinHeight}
          onPick={() => onPick(homeScreenKey)}
        />
      ) : null}
      {modules.map((module, index) => (
        <RailModuleItem
          key={module.key}
          module={module}
          label={t(module.labelKey)}
          current={moduleScreens(module).some((screen) => screen.key === selectedKey)}
          rail={rail}
          side={side}
          onPage={onPage}
          fly={fly}
          itemMinHeight={itemMinHeight}
          markerWidth={markerWidth}
          marginTop={index === firstPinned ? 'auto' : undefined}
          onPick={() => onPick(moduleScreens(module)[0]?.key)}
        />
      ))}
      {onMore ? (
        <MoreButton rail={rail} onPage={onPage} itemMinHeight={itemMinHeight} onMore={onMore} />
      ) : null}
    </>
  );
}
