import { Button, ConfigProvider, Menu, Modal, Skeleton } from 'antd';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { UndoToast } from '../components/undo-toast';
import type { MessageKey } from '../i18n/en';
import { UiKitProvider } from '../provider/ui-provider';
import { useMessages, useUiKit } from '../provider/use-ui';
import { chromeVars } from '../theme/extra';
import { chromeSet } from '../theme/palette';
import type { NavGroup } from './nav-types';
import {
  Brand,
  HeaderActions,
  ProductSwitcher,
  ScopeMenu,
  StatusBarContent,
  UserMenu,
  useGlobalSearch,
  useScopeChange,
  type ProductOption,
  type ScopeSwitcherProps,
  type DocumentSearchProps,
  type GlobalSearchApi,
  type StatusBarProps,
} from './header';
import { IconMenu } from './icons';
import { defaultLayout, mergeLayout, type LayoutConfig, type LayoutPatch } from './layout/config';
import { useOptionalLayout } from './layout/layout-provider';
import { deriveNav, moduleScreens } from './layout/nav-model';
import { searchScreens } from './layout/screen-search';
import type { OpenScreen } from './layout/tabs-bar';
import {
  closeScreen,
  homeScreenKey,
  neighbourKey,
  openScreen,
  readOpenScreens,
  writeOpenScreens,
} from './open-screens';
import { IconGrid } from './glyphs';
import { ModulesLauncherPanel, type ModulesLauncherProps } from './modules-launcher';
import {
  ConnectionStatusChip,
  OfflineConnectionBanner,
  type ShellConnectionState,
} from './connection-state';
import { NotificationMenu, type NotificationMenuProps } from './notification-menu';
import { ShellFrame } from './shell-frame';
import { YearMenu, YearSwitchedToast, useYearChange, type YearSwitcherProps } from './year-menu';
import './shell.css';

export {
  ProductSwitcher,
  ScopeSwitcher,
  UserMenu,
  type ProductOption,
  type ScopeOption,
  type ScopeSwitcherProps,
  type StatusBarProps,
} from './header';
export type { DocumentOption, DocumentSearchProps, DocumentSearchResult } from './header';
export type { ModulesLauncherProps } from './modules-launcher';
export {
  NotificationMenu,
  type NotificationMenuProps,
  type NotificationRow,
  type NotificationTone,
} from './notification-menu';
export type { YearOption, YearSwitcherProps } from './year-menu';

/** A navigation tree on its own, outside the shell. `AppShell` draws its navigation with `ShellFrame`. */
export function SideNav({
  groups = [],
  flags = {},
  selectedKey,
  collapsed,
  onCollapsedChange,
  onNavigate,
}: {
  groups?: NavGroup[];
  flags?: Record<string, boolean>;
  selectedKey?: string;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  onNavigate?: (key: string) => void;
}) {
  const t = useMessages();
  const visible = groups.filter((group) => {
    if (group.links.length === 0) {
      return false;
    }
    if (group.flag && flags[group.flag] === false) {
      return false;
    }
    return true;
  });
  const selectedGroup = visible.find((group) =>
    group.links.some((link) => link.key === selectedKey),
  )?.key;
  const [openKey, setOpenKey] = useState(selectedGroup);
  useEffect(() => {
    if (selectedGroup) {
      setOpenKey(selectedGroup);
    }
  }, [selectedGroup]);
  return (
    <nav aria-label={t('shell.nav.label')}>
      <button
        type="button"
        className="lq-nav-toggle"
        aria-expanded={!collapsed}
        onClick={() => onCollapsedChange?.(!collapsed)}
      >
        <IconMenu />
        <span className={collapsed ? 'lq-frame-sr' : undefined}>
          {collapsed ? t('shell.nav.expand') : t('shell.nav.collapse')}
        </span>
      </button>
      <Menu
        mode="inline"
        theme="dark"
        inlineCollapsed={collapsed}
        selectedKeys={selectedKey ? [selectedKey] : []}
        openKeys={collapsed || !openKey ? [] : [openKey]}
        onOpenChange={(keys) => {
          setOpenKey(keys.length > 0 ? keys[keys.length - 1] : undefined);
        }}
        onClick={({ key }) => onNavigate?.(key)}
        items={visible.map((group) => ({
          key: group.key,
          label: t(group.labelKey),
          children: group.links.map((link) => ({
            key: link.key,
            label:
              link.key === selectedKey ? (
                <>
                  <span className="lq-nav-marker" aria-hidden="true" />
                  {t(link.labelKey)}
                </>
              ) : (
                t(link.labelKey)
              ),
          })),
        }))}
      />
    </nav>
  );
}

/**
 * Dialogs portal to the body, outside the kit root, so the page behind them stays scroll-locked.
 * Their panel brings the kit's variables and focus ring back.
 */
function inKit(node: ReactNode) {
  return (
    <div className="lq-shell-dialog">
      <UiKitProvider>{node}</UiKitProvider>
    </div>
  );
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function useShellHotkeys(options: {
  globalSearch?: boolean;
  searchRef: RefObject<GlobalSearchApi | null>;
  onSearch?: () => void;
  onSave?: () => void;
  shortcutsOpen: boolean;
  onOpenShortcuts: () => void;
}) {
  const { globalSearch, searchRef, onSearch, onSave, shortcutsOpen, onOpenShortcuts } = options;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const chord = event.ctrlKey || event.metaKey;
      if (chord && event.key.toLowerCase() === 'k' && globalSearch && searchRef.current) {
        event.preventDefault();
        searchRef.current.open();
        return;
      }
      if (isTypingTarget(event.target)) {
        return;
      }
      if (event.key === '/' && !chord && !event.altKey) {
        event.preventDefault();
        onSearch?.();
        return;
      }
      if (chord && event.key.toLowerCase() === 's') {
        event.preventDefault();
        onSave?.();
        return;
      }
      if (event.key === '?' && !chord && !event.altKey) {
        event.preventDefault();
        onOpenShortcuts();
        return;
      }
      if (event.key === 'Escape' && !shortcutsOpen) {
        document.getElementById('main')?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [globalSearch, onOpenShortcuts, onSave, onSearch, searchRef, shortcutsOpen]);
}

/** The provider's layout, or one kept for this mount when the shell is used without a provider. */
function useShellLayout(): { config: LayoutConfig; update(patch: LayoutPatch): void } {
  const provided = useOptionalLayout();
  const [local, setLocal] = useState(defaultLayout);
  const updateLocal = useCallback((patch: LayoutPatch) => {
    setLocal((current) => mergeLayout(current, patch));
  }, []);
  return provided ?? { config: local, update: updateLocal };
}

/**
 * The screens opened this session, kept in `sessionStorage` so a reload keeps them. The current
 * screen is always listed. My Home, when the navigation has it, comes first and cannot be closed.
 * Closing the current screen moves to its neighbour through `onNavigate`, so the host's
 * unsaved-changes guard runs as for any other move.
 */
function useOpenScreens(
  navigation: NavGroup[],
  flags: Record<string, boolean> | undefined,
  selectedKey: string | undefined,
  onNavigate: ((key: string) => void) | undefined,
) {
  const [stored, setStored] = useState(() => readOpenScreens());
  useEffect(() => {
    if (selectedKey) {
      setStored((current) => openScreen(current, selectedKey));
    }
  }, [selectedKey]);
  useEffect(() => writeOpenScreens(stored), [stored]);
  const screens = useMemo(() => {
    const links = new Map(
      deriveNav(navigation, flags ?? {}).modules.flatMap((group) =>
        moduleScreens(group).map((link) => [link.key, link] as const),
      ),
    );
    const keys = [...stored.filter((key) => key !== homeScreenKey)];
    if (selectedKey && selectedKey !== homeScreenKey && !keys.includes(selectedKey)) {
      keys.push(selectedKey);
    }
    return [homeScreenKey, ...keys].flatMap((key): OpenScreen[] => {
      const link = links.get(key);
      return link ? [{ ...link, pinned: key === homeScreenKey }] : [];
    });
  }, [navigation, flags, stored, selectedKey]);
  const close = (key: string) => {
    if (key === selectedKey) {
      const next = neighbourKey(
        screens.map((entry) => entry.key),
        key,
      );
      if (!next) {
        return;
      }
      onNavigate?.(next);
    }
    setStored((current) => closeScreen(current, key));
  };
  return { screens, close };
}

/** "Now in <branch>", with Undo, after the tab moved to another branch. */
function SwitchedToast({
  switched,
  onUndo,
}: {
  switched: ScopeSwitcherProps['switched'];
  onUndo: (branchId: string) => void;
}) {
  const t = useMessages();
  const [shownKey, setShownKey] = useState<number | null>(null);
  const key = switched?.key ?? null;
  useEffect(() => {
    if (key !== null) {
      setShownKey(key);
    }
  }, [key]);
  if (!switched || shownKey !== switched.key) {
    return null;
  }
  const fromId = switched.fromId;
  return (
    <UndoToast
      key={switched.key}
      text={switched.notice ?? t('shell.scope.switched', { branch: switched.branch })}
      actionLabel={t('shell.scope.undo')}
      onAction={
        fromId
          ? () => {
              setShownKey(null);
              onUndo(fromId);
            }
          : undefined
      }
      onTimeout={() => setShownKey(null)}
    />
  );
}

export type { ShellConnectionState } from './connection-state';

export interface AppShellProps {
  products: ProductOption[];
  scope: ScopeSwitcherProps;
  /** The bell's count, rows and actions. Without it the bell reads "All caught up". */
  notifications?: NotificationMenuProps;
  userName: string;
  userRole: string;
  /** The employee code, shown under the name in the account menu. */
  userCode?: string;
  navigation?: NavGroup[];
  flags?: Record<string, boolean>;
  selectedKey?: string;
  onNavigate?: (key: string) => void;
  signOutForm?: string;
  /** Adds "Layout and colours" to the account menu. */
  onOpenLayout?: () => void;
  /** Adds "Change password" to the account menu. */
  onChangePassword?: () => void;
  /** Adds "My profile" to the account menu. */
  onOpenProfile?: () => void;
  screenKey: MessageKey;
  moduleKey: MessageKey;
  logoUrl?: string;
  children?: ReactNode;
  onSearch?: () => void;
  onSave?: () => void;
  /**
   * Shows the search in the header. It finds the screens in `navigation` by name or module and
   * opens one through `onNavigate`; Ctrl+K opens it.
   */
  globalSearch?: boolean;
  /** Adds documents to the header search. Needs `globalSearch`. */
  documentSearch?: DocumentSearchProps;
  /** The financial-year chip and its menu. With no years the chip is not drawn. */
  year?: YearSwitcherProps;
  /** Shows the Create button in the header. */
  onCreate?: () => void;
  /** The status bar's environment, business date, version, and Helpdesk and Help buttons. */
  statusBar?: StatusBarProps;
  /** The All modules launcher and the user's pins. Without it the rail shows every module. */
  modules?: ModulesLauncherProps;
  /** Offline state and queued changes for the header chip and offline banner. */
  connection?: ShellConnectionState;
}

/** A host that passes no notifications: the bell reads "All caught up". */
const noNotifications: NotificationMenuProps = { unread: 0, rows: [] };

function ModulesLauncherControls({
  modules,
  pins,
  launchable,
  selectedKey,
  launcherOpen,
  setLauncherOpen,
  launcherButton,
  closeLauncher,
  onNavigate,
}: {
  modules: ModulesLauncherProps;
  pins: readonly string[];
  launchable: ReturnType<typeof deriveNav>['modules'];
  selectedKey?: string;
  launcherOpen: boolean;
  setLauncherOpen: (value: boolean | ((was: boolean) => boolean)) => void;
  launcherButton: RefObject<HTMLButtonElement | null>;
  closeLauncher: () => void;
  onNavigate?: (key: string) => void;
}) {
  const t = useMessages();
  const triggerClass = launcherOpen ? 'lq-launcher-trigger is-open' : 'lq-launcher-trigger';
  return (
    <>
      <Button
        ref={launcherButton}
        type="text"
        aria-label={t('shell.modules.title')}
        aria-haspopup="dialog"
        aria-expanded={launcherOpen}
        className={triggerClass}
        icon={<IconGrid />}
        onClick={() => setLauncherOpen((was) => !was)}
      />
      <ModulesLauncherPanel
        open={launcherOpen}
        opener={launcherButton}
        modules={launchable}
        selectedKey={selectedKey}
        pinned={pins}
        onClose={closeLauncher}
        onOpen={(screenKey) => {
          setLauncherOpen(false);
          onNavigate?.(screenKey);
        }}
        onPin={(key, pin) =>
          modules.onPinChange(pin ? [...pins, key] : pins.filter((one) => one !== key))
        }
      />
    </>
  );
}

function ShellPageBody({
  switching,
  switched,
  yearSwitched,
  onUndoBranch,
  onUndoYear,
  children,
}: {
  switching?: boolean;
  switched: ScopeSwitcherProps['switched'];
  yearSwitched: YearSwitcherProps['switched'] | undefined;
  onUndoBranch: (branchId: string) => void;
  onUndoYear: (yearId: string) => void;
  children: ReactNode;
}) {
  const t = useMessages();
  return (
    <>
      <SwitchedToast switched={switched} onUndo={onUndoBranch} />
      <YearSwitchedToast switched={yearSwitched} onUndo={onUndoYear} />
      {switching ? (
        <div aria-busy="true">
          <span className="lq-frame-sr" role="status">
            {t('shell.scope.switching')}
          </span>
          <Skeleton active title paragraph={{ rows: 8 }} />
        </div>
      ) : null}
      {/* Hidden, not unmounted, while the branch changes: a refused switch leaves the page as it was. */}
      <div style={{ display: switching ? 'none' : 'contents' }}>{children}</div>
    </>
  );
}

function ShortcutsModal({
  open,
  globalSearch,
  onClose,
}: {
  open: boolean;
  globalSearch?: boolean;
  onClose: () => void;
}) {
  const t = useMessages();
  return (
    <Modal open={open} title={t('shell.shortcuts.title')} onCancel={onClose} footer={null} modalRender={inKit}>
      <ul>
        <li>{t('shell.shortcuts.skip')}</li>
        <li>{t('shell.shortcuts.arrows')}</li>
        <li>{t('shell.shortcuts.esc')}</li>
        <li>{t('shell.shortcuts.search')}</li>
        {globalSearch ? <li>{t('shell.shortcuts.globalSearch')}</li> : null}
        <li>{t('shell.shortcuts.save')}</li>
        <li>{t('shell.shortcuts.help')}</li>
      </ul>
    </Modal>
  );
}

/** The application shell: the header, keyboard shortcuts and title, around a `ShellFrame`. */
export function AppShell({
  products,
  scope,
  notifications,
  userName,
  userRole,
  userCode,
  navigation = [],
  flags,
  selectedKey,
  onNavigate,
  signOutForm,
  onOpenLayout,
  onChangePassword,
  onOpenProfile,
  screenKey,
  moduleKey,
  logoUrl,
  children,
  onSearch,
  onSave,
  globalSearch,
  documentSearch,
  year,
  onCreate,
  statusBar,
  modules,
  connection,
}: AppShellProps) {
  const t = useMessages();
  const { colorScheme } = useUiKit();
  const layout = useShellLayout();
  const scopeChange = useScopeChange(scope, inKit);
  const yearChange = useYearChange(year, scope, inKit);
  const openScreens = useOpenScreens(navigation, flags, selectedKey, onNavigate);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const launcherButton = useRef<HTMLButtonElement>(null);
  const closeLauncher = useCallback(() => setLauncherOpen(false), []);
  // The modules the user may open, besides fixed ones (My Home), and the ones on the rail.
  const launchable = useMemo(
    () =>
      deriveNav(navigation, flags ?? {}).modules.filter(
        (module) => !module.fixed && !module.pinned,
      ),
    [navigation, flags],
  );
  const pins = modules ? (modules.pinned ?? launchable.map((module) => module.key)) : undefined;
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // Header menus portal here, inside the kit root, so they keep its variables and focus ring.
  const searchRef = useRef<GlobalSearchApi>(null);
  const [chromeLayer, setChromeLayer] = useState<HTMLDivElement | null>(null);
  const inChrome = useCallback(() => chromeLayer ?? document.body, [chromeLayer]);
  useEffect(() => {
    document.title = `${t(screenKey)} · ${t(moduleKey)} · ${t('shell.wordmark')}`;
  }, [moduleKey, screenKey, t]);
  useShellHotkeys({
    globalSearch,
    searchRef,
    onSearch,
    onSave,
    shortcutsOpen,
    onOpenShortcuts: () => setShortcutsOpen(true),
  });

  // The navigation's header part, where a layout has one, sits between these two.
  const search = useGlobalSearch({
    search: (query) => searchScreens(navigation, flags ?? {}, query, t),
    onOpen: (key) => onNavigate?.(key),
    documents: documentSearch,
    apiRef: searchRef,
    modalRender: inKit,
  });
  const yearMenu = year ? (
    <YearMenu {...year} choose={yearChange.choose} trigger={yearChange.trigger} />
  ) : null;
  const header = (
    <ConfigProvider getPopupContainer={inChrome}>
      {products.length > 1 ? <ProductSwitcher products={products} /> : null}
      {modules && pins ? (
        <ModulesLauncherControls
          modules={modules}
          pins={pins}
          launchable={launchable}
          selectedKey={selectedKey}
          launcherOpen={launcherOpen}
          setLauncherOpen={setLauncherOpen}
          launcherButton={launcherButton}
          closeLauncher={closeLauncher}
          onNavigate={onNavigate}
        />
      ) : null}
      <Brand logoUrl={logoUrl} />
      <ScopeMenu {...scope} choose={scopeChange.choose} trigger={scopeChange.trigger} />
    </ConfigProvider>
  );
  const headerEnd = (
    <ConfigProvider getPopupContainer={inChrome}>
      {globalSearch ? search.trigger : <span aria-hidden="true" style={{ flex: 1 }} />}
      <HeaderActions year={yearMenu} onCreate={onCreate}>
        {connection ? <ConnectionStatusChip {...connection} /> : null}
        <NotificationMenu {...(notifications ?? noNotifications)} />
        <UserMenu
          name={userName}
          role={userRole}
          code={userCode}
          onProfile={onOpenProfile}
          signOutForm={signOutForm}
          onShortcuts={() => setShortcutsOpen(true)}
          onLayout={onOpenLayout}
          onChangePassword={onChangePassword}
        />
      </HeaderActions>
    </ConfigProvider>
  );
  return (
    <>
      <ShellFrame
        config={layout.config}
        navigation={navigation}
        flags={flags}
        selectedKey={selectedKey}
        onNavigate={(key) => onNavigate?.(key)}
        onConfigChange={layout.update}
        openScreens={openScreens.screens}
        onCloseScreen={openScreens.close}
        header={header}
        headerEnd={headerEnd}
        statusBar={statusBar ? <StatusBarContent {...statusBar} /> : undefined}
        railKeys={pins}
        onMore={modules ? () => setLauncherOpen(true) : undefined}
      >
        <ShellPageBody
          switching={scope.switching}
          switched={scope.switched}
          yearSwitched={year?.switched}
          onUndoBranch={(branchId) => {
            // The toast goes as Undo is pressed; focus returns to the branch button.
            scopeChange.returnFocus();
            scopeChange.choose(branchId);
          }}
          onUndoYear={(yearId) => {
            yearChange.returnFocus();
            yearChange.choose(yearId);
          }}
        >
          {connection && !connection.online ? (
            <OfflineConnectionBanner queued={connection.queued} />
          ) : null}
          {children}
        </ShellPageBody>
      </ShellFrame>
      <div
        ref={setChromeLayer}
        className="lq-shell-layer lq-chrome"
        style={chromeVars(chromeSet(layout.config.topColour, colorScheme))}
      />
      {/* Page dialogs, so they stay outside the chrome theme. */}
      {scopeChange.guard}
      {yearChange.guard}
      {globalSearch ? search.dialog : null}
      <ShortcutsModal
        open={shortcutsOpen}
        globalSearch={globalSearch}
        onClose={() => setShortcutsOpen(false)}
      />
    </>
  );
}
