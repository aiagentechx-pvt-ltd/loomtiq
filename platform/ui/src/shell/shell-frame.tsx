import { Button, ConfigProvider, Flex, Grid, Layout, theme } from 'antd';
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { useMediaQuery } from '../provider/ui-provider';
import { useMessages, useUiKit } from '../provider/use-ui';
import { chromeVars } from '../theme/extra';
import { chromeSet } from '../theme/palette';
import { shellMetrics } from '../theme/shell-metrics';
import { buildChromeTheme, shellRegionThemes } from '../theme/themes';
import type { NavGroup } from './nav-types';
import { IconMenu } from './icons';
import { siderWidthRange, type LayoutConfig, type LayoutPatch } from './layout/config';
import { NavDrawer } from './layout/nav-drawer';
import {
  hasPart,
  resolveNavLayout,
  showsScreens,
  type NavLayoutChrome,
  type NavRegion,
} from './layout/nav-layouts';
import { deriveNav } from './layout/nav-model';
import { navParts } from './layout/parts';
import { MenuButton } from './layout/parts/menu-button';
import type { NavPartProps, RailFootActions } from './layout/parts/types';
import { Resizer } from './layout/resizer';
import { TabsBar, type OpenScreen } from './layout/tabs-bar';
import { SidePanelRegion, SidePanelSheet } from './layout/side-panel';
import { ShellSlotsProvider } from './layout/slots';
import { chromeForViewport, flyWidthFromChrome, useFlyPin } from './layout/use-fly-pin';
import './shell.css';

const { Header, Sider, Footer } = Layout;

/** The header band, in the chrome theme so its tokens (height, border, colours) are the chrome's. */
function FrameHeader({ children, vars }: { children: ReactNode; vars: CSSProperties }) {
  const { token } = theme.useToken();
  return (
    <Layout className="lq-frame-header-band" style={{ flex: 'none' }}>
      <Header
        className="lq-frame-header lq-chrome"
        style={{
          ...vars,
          display: 'flex',
          alignItems: 'center',
          gap: token.size,
          borderBottom: `${token.lineWidth}px solid ${token.colorSplit}`,
        }}
      >
        {children}
      </Header>
    </Layout>
  );
}

export interface ShellFrameProps {
  config: LayoutConfig;
  navigation: NavGroup[];
  flags?: Record<string, boolean>;
  selectedKey?: string;
  onNavigate(key: string): void;
  onConfigChange(patch: LayoutPatch): void;
  /** Header band content (Task 5 fills it with product, scope, notifications and user menu). */
  header?: ReactNode;
  /** Header content drawn after the navigation's header part, such as the search and the actions. */
  headerEnd?: ReactNode;
  statusBar?: ReactNode;
  /**
   * Draws the frame as a still picture for the layout preview: always wide, no skip link, no
   * drawer or sheet, no resizers or fold button, and a plain `div` in place of `main`. It never
   * calls `onConfigChange`.
   */
  preview?: boolean;
  /** The screens opened this session. With `config.tabs` on and this given, the tabs bar shows. */
  openScreens?: readonly OpenScreen[];
  /** Closes an open screen. The host moves to a neighbour when it was the current one. */
  onCloseScreen?(key: string): void;
  /** The modules the rail shows (the user's pins). Every module when not given. */
  railKeys?: readonly string[];
  /** Adds "More" to the rail, which opens the All modules launcher. */
  onMore?: NavPartProps['onMore'];
  /** The view and help buttons at the foot of the rail, and of the drawer. */
  railFoot?: RailFootActions;
  children?: ReactNode;
}

/** The width of a rail of icons, for the header that stands beside it. A rail with names is wider. */
function railWidthVariable(chrome: NavLayoutChrome | undefined): Record<'--lq-rail-width', string> {
  return { '--lq-rail-width': `${chrome?.railIconsWidth ?? shellMetrics.railIconsWidth}px` };
}

/** A page region's padding, also named in variables because the breadcrumb bar crosses it. */
function pageRegionPadding({
  top,
  inline,
  bottom,
}: {
  top: number;
  inline: number;
  bottom: number;
}): CSSProperties & Record<'--lq-page-inset-block' | '--lq-page-inset-inline', string> {
  return {
    '--lq-page-inset-block': `${top}px`,
    '--lq-page-inset-inline': `${inline}px`,
    padding: `${top}px ${inline}px ${bottom}px`,
  };
}

/** Help opens a dialog or a page, so the drawer closes first and focus belongs to its opener. */
function footInDrawer(
  foot: RailFootActions,
  closeDrawer: () => void,
  opener: RefObject<HTMLElement | null>,
): RailFootActions {
  const { help, onShortcuts } = foot;
  return {
    ...foot,
    help: help && {
      ...help,
      onChoose: (key) => {
        closeDrawer();
        help.onChoose(key, opener.current);
      },
    },
    onShortcuts: () => {
      closeDrawer();
      onShortcuts();
    },
  };
}

/** The shell's regions, laid out from one `LayoutConfig`. */
export function ShellFrame({
  config,
  navigation,
  flags = {},
  selectedKey,
  onNavigate,
  onConfigChange,
  header,
  headerEnd,
  statusBar,
  preview = false,
  openScreens,
  onCloseScreen,
  railKeys,
  onMore,
  railFoot,
  children,
}: ShellFrameProps) {
  const t = useMessages();
  const { token } = theme.useToken();
  const { colorScheme, density, motion } = useUiKit();
  const chromeTheme = useMemo(
    () => buildChromeTheme(colorScheme, density, { motion, colour: config.topColour }),
    [colorScheme, density, motion, config.topColour],
  );
  const headerVars = useMemo(
    () => chromeVars(chromeSet(config.topColour, colorScheme)),
    [config.topColour, colorScheme],
  );
  const railTheme = useMemo(
    () => buildChromeTheme(colorScheme, density, { motion, colour: config.railColour }),
    [colorScheme, density, motion, config.railColour],
  );
  const railVars = useMemo(
    () => chromeVars(chromeSet(config.railColour, colorScheme)),
    [config.railColour, colorScheme],
  );
  // The preview is drawn at 1280px, so it counts as wide whatever the real viewport is. Both hooks
  // run either way, so `preview` can change on a mounted frame.
  const viewportNarrow = Grid.useBreakpoint().lg === false;
  // Below 1280px the screen list folds for display only; the saved fold is left as it is.
  const viewportFolds = !useMediaQuery('(min-width: 1280px)');
  const narrow = !preview && viewportNarrow;
  const autoFold = !preview && viewportFolds;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  // A width being dragged, shown before it is committed to the config on pointer-up.
  const [draftSider, setDraftSider] = useState<number | null>(null);
  const [draftAside, setDraftAside] = useState<number | null>(null);
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);
  const [footerSlot, setFooterSlot] = useState<HTMLDivElement | null>(null);
  const setAsideOpen = useCallback(
    (open: boolean) => {
      if (!preview) {
        onConfigChange({ aside: { open } });
      }
    },
    [onConfigChange, preview],
  );
  useEffect(() => {
    if (!narrow) {
      setDrawerOpen(false);
    }
  }, [narrow]);
  const nav = deriveNav(navigation, flags, selectedKey);
  const siderWidth = draftSider ?? config.siderWidth;
  const { navSide } = config;
  const collapsed = config.collapsed || autoFold;
  const row = resolveNavLayout(config.nav, navParts);
  const rowChrome = row.chrome;
  const flyPin = rowChrome?.flyPin === true;
  const flyWidth = flyWidthFromChrome(rowChrome);
  const { fly, flyRegion, flyPushes, clearFlyOnNavigate } = useFlyPin({
    flyEnabled: Boolean(row.regions.fly) && !narrow,
    flyPin,
    navPinned: config.navPinned,
    preview,
    autoFold,
    narrow,
    currentModuleKey: nav.module?.key,
    onConfigChange,
  });

  const go = (key: string | undefined) => {
    if (key) {
      setDrawerOpen(false);
      clearFlyOnNavigate();
      onNavigate(key);
    }
  };
  const railShown = row.regions.rail !== undefined && config.rail !== 'hidden';
  const railFull = rowChrome?.railFullHeight === true && config.rail === 'icons' && !narrow;
  const partProps: NavPartProps = {
    nav,
    selectedKey,
    onPick: go,
    side: navSide,
    rail: config.rail === 'hidden' ? 'labels' : config.rail,
    colour: config.railColour,
    collapsed,
    railKeys,
    onMore,
    fly,
    foot: railFoot,
    chrome: chromeForViewport(rowChrome, autoFold),
  };
  // The header's parts take the header's colour; the others the rail's.
  const part = (region: NavRegion, props: NavPartProps = partProps) => {
    const id = row.regions[region];
    const Part = id ? navParts[id] : undefined;
    return Part ? (
      <Suspense key={region} fallback={null}>
        <Part {...props} colour={region === 'top' ? config.topColour : props.colour} />
      </Suspense>
    ) : null;
  };
  const drawerProps: NavPartProps = {
    ...partProps,
    rail: 'labels',
    collapsed: false,
    inDrawer: true,
    // The drawer is the only module switch on a narrow screen, so it lists every module.
    railKeys: undefined,
    onMore: undefined,
    fly: undefined,
    foot: railFoot && footInDrawer(railFoot, () => setDrawerOpen(false), opener),
  };
  // The drawer is the way to switch module on a narrow screen, so it lists them whatever the row.
  const DrawerRail = navParts.rail;
  const DrawerScreens = navParts['side-group'];
  // A row may put the menu button in the header itself. The preview draws that one but no other,
  // as it has no drawer for the button to open.
  const ownsMenuButton = hasPart(row, 'menu-button');
  const hasMenuButton =
    !preview && (narrow || ownsMenuButton || (row.regions.rail !== undefined && !railShown));
  // On a narrow screen the drawer reaches everything, so only the strip that picks the drawer's
  // section stays; the header, title and floating parts give way.
  const stripShown = !narrow || row.regions.side === 'side-list';
  const treeSide = row.regions.side === 'side-tree';
  const toggleLabel = collapsed ? t('shell.nav.expand') : t('shell.nav.collapse');
  const resizer =
    config.resizable && !collapsed && !preview ? (
      <Resizer
        value={config.siderWidth}
        min={siderWidthRange.min}
        max={siderWidthRange.max}
        edge={navSide === 'start' ? 'end' : 'start'}
        label={t('shell.nav.resize')}
        onInput={setDraftSider}
        onAbort={() => setDraftSider(null)}
        onChange={(next) => {
          setDraftSider(null);
          onConfigChange({ siderWidth: next });
        }}
      />
    ) : null;

  const hairline = `${token.lineWidth}px solid ${token.colorBorderSecondary}`;

  // The handle sits on the edge facing the work area, and comes first in tab order when mirrored.
  const screenSider = row.regions.side ? (
    <Sider
      key="screens"
      theme="light"
      className={collapsed ? 'lq-frame-screens is-collapsed' : 'lq-frame-screens'}
      width={collapsed ? 'var(--lq-sider-collapsed-width)' : siderWidth}
      style={{
        position: 'relative',
        padding: `${token.size}px ${collapsed ? 0 : token.sizeXS}px`,
        [navSide === 'start' ? 'borderInlineEnd' : 'borderInlineStart']: treeSide
          ? `${token.lineWidth}px solid var(--lq-chrome-border)`
          : hairline,
      }}
    >
      {navSide === 'end' ? resizer : null}
      <Flex
        component="nav"
        vertical
        aria-label={t('shell.nav.screens')}
        style={{ minHeight: '100%' }}
      >
        {part('side')}
        {autoFold || preview ? null : (
          <Button
            type="text"
            size="small"
            aria-expanded={!collapsed}
            aria-label={toggleLabel}
            icon={<IconMenu />}
            onClick={() => onConfigChange({ collapsed: !collapsed })}
            style={{ marginTop: 'auto', alignSelf: collapsed ? 'center' : 'flex-end' }}
          />
        )}
      </Flex>
      {navSide === 'start' ? resizer : null}
    </Sider>
  ) : null;
  // The tree is drawn on the rail colour, so its column takes that set's theme and variables.
  const screenList =
    screenSider && treeSide ? (
      <ConfigProvider key="screens" theme={railTheme}>
        <div className="lq-chrome" style={{ display: 'contents', ...railVars }}>
          {screenSider}
        </div>
      </ConfigProvider>
    ) : (
      screenSider
    );

  // The slots and the page never change place, so pages portalled into them keep state. The page
  // title and footer sit inside `main`, so the skip link lands on the title and its actions.
  const workBody = (
    <>
      {/* Always drawn, so the slot keeps its parent and its node on every layout. */}
      <div className="lq-frame-title-row">
        {narrow ? null : part('title')}
        <div
          ref={setHeaderSlot}
          className="lq-frame-slot"
          data-slot="shell-header"
          style={pageRegionPadding({
            top: token.sizeMD,
            inline: token.sizeLG,
            bottom: token.sizeXXS,
          })}
        />
      </div>
      <div
        className="lq-frame-main"
        style={pageRegionPadding({
          top: token.size,
          inline: token.sizeLG,
          bottom: token.sizeMD,
        })}
      >
        {children}
      </div>
      <div
        ref={setFooterSlot}
        className="lq-frame-slot"
        data-slot="shell-footer"
        style={{
          padding: `${token.sizeXS}px ${token.sizeLG}px`,
          borderTop: hairline,
          background: token.colorBgContainer,
        }}
      />
    </>
  );
  const work = (
    <div key="work" className="lq-frame-work">
      {preview ? (
        <div className="lq-frame-landmark">{workBody}</div>
      ) : (
        <main id="main" tabIndex={-1} className="lq-frame-landmark">
          {workBody}
        </main>
      )}
    </div>
  );
  const aside = (
    <SidePanelRegion
      key="aside"
      mode={config.aside.mode}
      navSide={navSide}
      narrow={narrow}
      width={draftAside ?? config.aside.width}
      committedWidth={config.aside.width}
      onResizeInput={setDraftAside}
      onResizeAbort={() => setDraftAside(null)}
      onResize={(width) => {
        setDraftAside(null);
        onConfigChange({ aside: { width } });
      }}
    />
  );
  // DOM order is visual order, so keyboard order follows the mirrored layout. A full-height rail is the
  // exception: it is drawn beside the header and still comes after it.
  const rails = narrow || !railShown ? null : part('rail');
  const screens =
    narrow || !screenList ? [work] : navSide === 'start' ? [screenList, work] : [work, screenList];
  const column = (
    <Layout
      key="column"
      className="lq-frame-column"
      style={
        flyPushes
          ? {
              [navSide === 'start' ? 'paddingInlineStart' : 'paddingInlineEnd']: flyWidth,
            }
          : undefined
      }
    >
      {fly ? (
        <div ref={flyRegion} style={{ display: 'contents' }}>
          {part('fly')}
        </div>
      ) : null}
      {stripShown ? part('strip') : null}
      {config.tabs && openScreens ? (
        <TabsBar
          screens={openScreens}
          selectedKey={selectedKey}
          onPick={go}
          onClose={(key) => onCloseScreen?.(key)}
        />
      ) : null}
      <Layout hasSider={screens.length > 1}>{screens}</Layout>
    </Layout>
  );
  const frameRow = navSide === 'start' ? [rails, column, aside] : [aside, column, rails];

  return (
    <ShellSlotsProvider
      pageChrome={config.pageChrome}
      header={headerSlot}
      footer={footerSlot}
      asideOpen={config.aside.open}
      onAsideOpenChange={setAsideOpen}
    >
      <Layout
        className="lq-frame"
        data-nav-side={navSide}
        data-rail={config.rail}
        data-rail-full={railFull}
        data-preview={preview}
        style={{
          ...railWidthVariable(rowChrome),
          ...(preview ? { minHeight: 0, height: '100%' } : {}),
        }}
      >
        {preview ? null : (
          <a className="lq-skip" href="#main">
            {t('shell.skip')}
          </a>
        )}
        <ConfigProvider theme={chromeTheme}>
          <FrameHeader vars={headerVars}>
            {hasMenuButton || (preview && ownsMenuButton) ? (
              <MenuButton
                {...partProps}
                menu={{ open: drawerOpen, opener, onOpen: () => setDrawerOpen(true) }}
              />
            ) : null}
            {header}
            {narrow || ownsMenuButton ? null : part('top')}
            {headerEnd}
          </FrameHeader>
        </ConfigProvider>
        <Layout className="lq-frame-body" hasSider={!narrow}>
          {frameRow}
        </Layout>
        {config.statusBar && statusBar ? (
          <Footer
            role="contentinfo"
            className="lq-frame-status"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: token.sizeLG,
              minHeight: shellMetrics.statusBarHeight,
              fontSize: token.fontSizeSM,
              lineHeight: token.lineHeightSM,
              color: token.colorTextSecondary,
              borderTop: hairline,
            }}
          >
            <ConfigProvider theme={shellRegionThemes(colorScheme).statusBar}>
              {statusBar}
            </ConfigProvider>
          </Footer>
        ) : null}
        {preview ? null : (
          <>
            <NavDrawer
              open={hasMenuButton && drawerOpen}
              side={navSide}
              opener={opener}
              onClose={() => setDrawerOpen(false)}
            >
              {DrawerRail ? <DrawerRail {...drawerProps} /> : null}
              {/* On a wide screen a row that lists screens by itself keeps them there; repeating
                  them would give two landmarks the same name. */}
              {narrow || !showsScreens(row, railShown) ? (
                <nav aria-label={t('shell.nav.screens')}>
                  {row.regions.side === 'side-list'
                    ? part('side', drawerProps)
                    : DrawerScreens && <DrawerScreens {...drawerProps} />}
                </nav>
              ) : null}
            </NavDrawer>
            <SidePanelSheet narrow={narrow} />
          </>
        )}
      </Layout>
    </ShellSlotsProvider>
  );
}
