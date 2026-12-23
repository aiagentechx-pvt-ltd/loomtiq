import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Outlet, useLocation, useMatches, useNavigate } from 'react-router';
import {
  AppShell,
  CommandOwnerProvider,
  PageFrame,
  homeScreenKey,
  useMessages,
  type MessageKey,
  type NavGroup,
} from '@loomtiq/ui/shell';
import { assignmentAllows, routeAllowed, routeHref, type WebRoute } from '../modules/registry';
import { commandOwnerOf, scopeKey, type MenuResponse } from '../session/menu';
import { recordRecent } from '../session/recent';
import { useSession } from '../session/session';
import { markSignedOut } from '../session/sign-out-notice';
import { markTabStarted, tabStarted } from '../session/tab-start';
import { crumbsFor, pageTitleKey } from './breadcrumbs';
import { buildStatusBar } from './build-info';
import { withHelpdesk } from './helpdesk';
import { OutletBoundary } from './boundary';
import { usePreference } from './home-preferences';
import { navigationFor } from './navigation';
import { OptionalPart } from './optional-part';
import { partyFrame, shellProducts } from './party-frame';
import { recentFor } from './recent-view';
import { branchName, knownBranchName, roleLabel, toScopeSwitcher } from './scope-view';
import { ScreenYearProvider, useTabYear } from './tab-year';

export const SIGN_OUT_FORM_ID = 'loomtiq-sign-out';

const ChangePassword = lazy(() => import('./change-password'));

/** My Home is open to every signed-in user, so it is not a registered route with a permission. */
const homeGroup: NavGroup = {
  key: 'home',
  iconKey: 'home',
  fixed: true,
  labelKey: 'nav.home',
  links: [{ key: homeScreenKey, labelKey: 'nav.home' }],
};

const PageActionsContext = createContext<HTMLElement | null>(null);

export function PageActions({ children }: { children: ReactNode }) {
  const slot = useContext(PageActionsContext);
  if (!slot) {
    return null;
  }
  return createPortal(children, slot);
}

function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1600px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1600px)');
    const update = () => setWide(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return wide;
}

const loadSessionWarning = () => import('./session-warning');
const loadSessionLock = () => import('./session-lock');
const SessionWarning = lazy(loadSessionWarning);
const SessionLock = lazy(loadSessionLock);

/** Posts the sign-out form, as the account menu's Sign out does. */
export function submitSignOut(): void {
  const form = document.getElementById(SIGN_OUT_FORM_ID);
  if (form instanceof HTMLFormElement) {
    form.requestSubmit();
  }
}

export function SignOutForm() {
  const session = useSession();
  return (
    <form
      id={SIGN_OUT_FORM_ID}
      method="post"
      action="/auth/logout"
      onSubmit={() => {
        session.clearForSignOut();
        markSignedOut();
      }}
    />
  );
}

/** Whole minutes of the idle limit, for the lock screen's text. */
export function idleMinutesOf(seconds: number | undefined): number {
  return Math.max(Math.round((seconds ?? 0) / 60), 1);
}

/**
 * A container for the lock screen at the end of `body`. While it is there every other child of
 * `body` is inert and hidden from assistive technology: the app root, and any dialog, drawer or
 * menu antd portalled out of it. Focus returns to where it was when the lock lifts.
 */
function useLockLayer(locked: boolean): HTMLElement | null {
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!locked) {
      return;
    }
    const before = document.activeElement;
    const host = document.createElement('div');
    document.body.append(host);
    const covered = [...document.body.children].filter(
      (child) => child !== host && !child.hasAttribute('inert'),
    );
    for (const child of covered) {
      child.setAttribute('inert', '');
      child.setAttribute('aria-hidden', 'true');
    }
    setLayer(host);
    return () => {
      for (const child of covered) {
        child.removeAttribute('inert');
        child.removeAttribute('aria-hidden');
      }
      host.remove();
      setLayer(null);
      if (before instanceof HTMLElement && before.isConnected) {
        before.focus();
      }
    };
  }, [locked]);
  return layer;
}

/**
 * The idle warning, and the lock screen over the shell. The shell, and its unsaved input, stay
 * mounted beneath the lock.
 */
function SessionOverlays({ menu, onStayed }: { menu: MenuResponse; onStayed: () => void }) {
  const session = useSession();
  const idle = session.idle;
  const layer = useLockLayer(session.locked);
  if (session.locked) {
    if (!layer) {
      return null;
    }
    return createPortal(
      <Suspense fallback={null}>
        <SessionLock
          employee={{ name: menu.user.displayName ?? menu.user.loginId, code: menu.user.loginId }}
          idleMinutes={idleMinutesOf(idle?.clock.idleLimitSeconds)}
          onUnlock={session.unlock}
          onNotYou={submitSignOut}
        />
      </Suspense>,
      layer,
    );
  }
  // At 0:00 the warning stays while the server is asked, so Stay signed in still works.
  if (!idle || idle.phase === 'active') {
    return null;
  }
  return (
    <OptionalPart>
      <Suspense fallback={null}>
        <SessionWarning
          clock={idle.clock}
          onStay={session.stay}
          onStayed={onStayed}
          onSignOut={submitSignOut}
        />
      </Suspense>
    </OptionalPart>
  );
}

/** The toast after a switch; a fallback from a branch that left the scope says so. */
function switchedView(
  menu: MenuResponse,
  switched: NonNullable<ReturnType<typeof useSession>['switched']>,
  t: ReturnType<typeof useMessages>,
) {
  const branch = branchName(menu, switched.toId);
  const from = switched.lostId ? knownBranchName(menu, switched.lostId) : undefined;
  return {
    key: switched.key,
    branch,
    fromId: switched.fromId,
    notice: switched.lostId
      ? from
        ? t('shell.scope.lost', { from, branch })
        : t('shell.scope.lostUnknown', { branch })
      : undefined,
  };
}

function isWebRoute(handle: unknown): handle is WebRoute {
  return (
    typeof handle === 'object' &&
    handle !== null &&
    'permission' in handle &&
    'title' in handle
  );
}

export function ShellLayout({ routes }: { routes: readonly WebRoute[] }) {
  const session = useSession();
  const navigate = useNavigate();
  const matches = useMatches();
  const t = useMessages();
  const wide = useWide();
  const [stayed, setStayed] = useState(false);
  const { pathname: shownPath } = useLocation();
  // "Still signed in" belongs to the screen it was shown on.
  useEffect(() => {
    setStayed(false);
  }, [shownPath]);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const { pathname } = useLocation();
  // The confirmation belongs to the screen it was shown on.
  useEffect(() => {
    setPasswordChanged(false);
  }, [pathname]);
  const tabYear = useTabYear();
  const matched = [...matches].reverse().find((match) => isWebRoute(match.handle));
  const readyMenu = session.status === 'ready' ? session.menu : null;
  const menuReady = readyMenu !== null;
  // A tab already holds both files before a deploy can remove them. A failed load is not shown:
  // the real render asks again through `lazy` and fails where it should, the warning alone
  // disappearing and the lock reaching the error page.
  useEffect(() => {
    if (!menuReady) {
      return;
    }
    for (const load of [loadSessionWarning, loadSessionLock]) {
      load().catch(() => undefined);
    }
  }, [menuReady]);
  const recentUser = readyMenu ? `${readyMenu.user.tenantId}:${readyMenu.user.id}` : null;
  const recentRoute = matched && isWebRoute(matched.handle) ? matched.handle : undefined;
  const recentSplat = matched?.params['*'];
  // My Home's Recent widget: each screen or record opened, kept in this browser only.
  useEffect(() => {
    if (!recentUser || !recentRoute) {
      return;
    }
    const opened = recentFor(recentRoute, recentSplat, pathname);
    if (opened) {
      recordRecent(recentUser, opened);
    }
  }, [recentUser, recentRoute, recentSplat, pathname]);
  const user = session.menu?.user;
  const userKey = user ? `${user.tenantId}:${user.id}` : null;
  const pins = usePreference(userKey, 'pinnedModules');
  useStartOn(userKey, routes);
  const party = session.menu ? partyFrame(session.menu) : null;
  if (session.status !== 'ready' || !session.menu) {
    return null;
  }
  const menu = session.menu;
  const current = matched?.handle;
  const route = current && isWebRoute(current) ? current : undefined;
  const allowed = routes.filter((item) => routeAllowed(menu, item));
  const titled = [...matches].reverse().find((match) => {
    const handle = match.handle;
    return typeof handle === 'object' && handle !== null && 'title' in handle;
  })?.handle as { title: WebRoute['title']; home?: boolean } | undefined;
  const title = route?.title ??
    titled?.title ??
    allowed[0]?.title ?? {
      moduleKey: 'shell.wordmark' as MessageKey,
      screenKey: 'shell.accessDenied.none' as MessageKey,
    };
  const role = roleLabel(menu);
  // A screen that draws its own page frame says so, so the heading is not drawn twice.
  // PageActions render nothing on such a route: the screen puts its actions in its own frame.
  const ownsFrame = [...matches].some(
    (match) =>
      typeof match.handle === 'object' &&
      match.handle !== null &&
      'ownsFrame' in match.handle &&
      match.handle.ownsFrame === true,
  );
  const crumbs = crumbsFor(
    route,
    routes,
    (item) => routeAllowed(menu, item) && assignmentAllows(item, menu.assignment?.level),
    matched?.params['*'],
  );
  // A screen that filters by year starts again in the new year; other screens are not affected.
  const yearFiltered = route?.yearFiltered === true;
  const screenYear = {
    year: tabYear.current,
    viewOnly: yearFiltered && tabYear.current?.state === 'closed',
  };
  const outletKey =
    yearFiltered && tabYear.current ? `${scopeKey(menu)}:${tabYear.current.id}` : scopeKey(menu);
  return (
    <>
      <SignOutForm />
      <SessionOverlays menu={menu} onStayed={() => setStayed(true)} />
      <AppShell
        products={shellProducts(party)}
        scope={{
          ...toScopeSwitcher(menu, wide, session.goneBranchIds),
          ...party?.scope,
          dirty: session.dirty,
          onSaveDirty: session.saveDirty,
          onChange: (branchId) => void session.switchBranch(branchId),
          switching: session.switching,
          switched: session.switched && switchedView(menu, session.switched, t),
        }}
        userName={menu.user.displayName ?? menu.user.loginId}
        userRole={role ? t(role) : ''}
        userCode={menu.user.loginId}
        onOpenProfile={() => void navigate('/profile')}
        navigation={[...(party ? [] : [homeGroup]), ...navigationFor(menu, routes)]}
        flags={{}}
        // A step page has no menu link of its own, so its parent's link stays highlighted.
        selectedKey={
          route?.nav?.link ??
          routes.find((item) => item.path === route?.parent)?.nav?.link ??
          (titled?.home ? homeScreenKey : undefined)
        }
        onNavigate={(key) => {
          if (key === homeScreenKey) {
            void navigate('/');
            return;
          }
          const target = routes.find((item) => item.nav?.link === key);
          if (target) {
            void navigate(`/${routeHref(target)}`);
          }
        }}
        signOutForm={SIGN_OUT_FORM_ID}
        onOpenLayout={() => void navigate('/settings/layout')}
        onChangePassword={() => {
          setPasswordChanged(false);
          setPasswordOpen(true);
        }}
        screenKey={title.screenKey}
        moduleKey={title.moduleKey}
        globalSearch
        year={tabYear.year}
        modules={{
          pinned: pins.value ?? null,
          // A save that fails puts the rail back as it was, which the person sees.
          onPinChange: (next) => void pins.save(next).catch(() => undefined),
        }}
        statusBar={withHelpdesk(buildStatusBar(), menu, route)}
      >
        {stayed ? <p role="status">{t('shell.session.stayed')}</p> : null}
        {session.switchFailure ? (
          <p role="alert">
            {t('shell.scope.switchFailed')}
            {session.switchFailure.code
              ? ` ${t('shell.error.code', { code: session.switchFailure.code })}`
              : ''}
          </p>
        ) : null}
        {passwordChanged ? <p role="status">{t('access.password.changed')}</p> : null}
        <ScreenYearProvider value={screenYear}>
          <CommandOwnerProvider owner={commandOwnerOf(menu)}>
            <PageActionsContext.Provider value={slot}>
              {ownsFrame ? (
                <OutletBoundary key={outletKey} resetKey={outletKey}>
                  <Outlet />
                </OutletBoundary>
              ) : (
                <PageFrame
                  crumbs={crumbs}
                  onCrumb={(href) => void navigate(href)}
                  titleKey={pageTitleKey(route, title.screenKey, matched?.params['*'])}
                  subtitle={route?.subtitleKey ? t(route.subtitleKey) : undefined}
                  actions={<div ref={setSlot} className="lq-page-actions" />}
                >
                  <OutletBoundary key={outletKey} resetKey={outletKey}>
                    <Outlet />
                  </OutletBoundary>
                </PageFrame>
              )}
            </PageActionsContext.Provider>
          </CommandOwnerProvider>
        </ScreenYearProvider>
      </AppShell>
      {passwordOpen ? (
        <Suspense fallback={null}>
          <ChangePassword
            onChanged={() => {
              setPasswordOpen(false);
              setPasswordChanged(true);
            }}
            onClose={() => setPasswordOpen(false)}
          />
        </Suspense>
      ) : null}
    </>
  );
}

/**
 * The user's start screen (`startOn`). The first time a tab shows the shell
 * after sign-in, on My Home, it opens that screen once. A screen the user no longer holds is
 * skipped, so the tab stays on My Home.
 */
function useStartOn(userKey: string | null, routes: readonly WebRoute[]) {
  const session = useSession();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const startOn = usePreference(userKey, 'startOn');
  const pending = useRef<boolean | null>(null);
  const menu = session.status === 'ready' ? session.menu : null;
  if (pending.current === null && menu) {
    pending.current = !tabStarted() && pathname === '/';
    markTabStarted();
  }
  useEffect(() => {
    if (!pending.current || !menu || startOn.value === undefined) {
      return;
    }
    pending.current = false;
    const route = routes.find((item) => item.nav?.link === startOn.value);
    if (
      pathname === '/' &&
      route &&
      routeAllowed(menu, route) &&
      assignmentAllows(route, menu.assignment?.level)
    ) {
      void navigate(`/${routeHref(route)}`, { replace: true });
    }
  }, [menu, navigate, pathname, routes, startOn.value]);
}
