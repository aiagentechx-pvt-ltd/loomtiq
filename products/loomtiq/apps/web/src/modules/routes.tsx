import {
  Suspense,
  useCallback,
  useMemo,
  useState,
  type LazyExoticComponent,
  type ComponentType,
} from 'react';
import { Navigate, Outlet, useNavigate, useSearchParams, type RouteObject } from 'react-router';
import {
  AccessDenied,
  ChooseBranchPage,
  lazyWithReload,
  MyHome,
  NoBranchPage,
  NotFound as NotFoundPage,
  SignInPage,
  useMessages,
  type NoBranchFieldErrors,
  type SignInNotice,
  type SignInState,
} from '@loomtiq/ui/shell';
import { partyRouteAllowed } from './supplier-routes';
import { allows, allowsScreen, assignmentAllows, routeAllowed, type WebRoute } from './registry';
import { useSession, type SignedOutReason } from '../session/session';
import { takeSignedOut } from '../session/sign-out-notice';
import { useChosenBranch } from '../session/use-chosen-branch';
import { BranchZone, BranchZoneGate } from '../shell/branch-zone';
import { useHomePreferences } from '../shell/home-preferences';
import { homeGreeting } from '../shell/home-view';
import { homeWidgets, useWorkingContext } from '../shell/home-widgets';
import { partyFrame } from '../shell/party-frame';
import { PartyLayout } from '../shell/party-layout';
import { RouteError } from '../shell/route-error';
import { buildStatusBar, buildSupportEmail } from '../shell/build-info';
import { idleMinutesOf, ShellLayout, SignOutForm, submitSignOut } from '../shell/layout';

const LayoutScreenPage = lazyWithReload(() => import('../shell/layout-screen-page'));
const ProfilePage = lazyWithReload(() => import('../shell/profile-page'));
const SessionLock = lazyWithReload(() => import('../shell/session-lock'));

const pages = new WeakMap<WebRoute, LazyExoticComponent<ComponentType>>();

function loadPage(route: WebRoute): LazyExoticComponent<ComponentType> {
  const existing = pages.get(route);
  if (existing) {
    return existing;
  }
  const page = lazyWithReload(route.lazy);
  pages.set(route, page);
  return page;
}

/** `?reason=` names why a session ended. Any other value is ignored. */
function reasonOf(value: string | null): SignedOutReason | null {
  return value === 'timed-out' || value === 'elsewhere' ? value : null;
}

function SignedOut({ code, reason }: { code: string | null; reason: SignedOutReason | null }) {
  // Read once per mount so a re-render does not lose the notice after the flag is cleared.
  const [signedOut] = useState(() => takeSignedOut());
  const notice: SignInNotice | null = code
    ? { kind: 'failed', code }
    : signedOut
      ? { kind: 'signed-out' }
      : null;
  const state: SignInState = reason ?? 'default';
  return <SignInPage variant="redirect" signInHref="/auth/login" state={state} notice={notice} />;
}

const branchErrors = ['branchRequired', 'branchTooLong', 'alreadyWaiting', 'notNeeded'] as const;

/** The API's refusals as the page names them. A key it does not know is the generic one. */
function noBranchErrors(fields: { branchText?: string; note?: string }): NoBranchFieldErrors {
  const branch = fields.branchText;
  return {
    ...(branch
      ? {
          branchText: branchErrors.find((key) => key === branch) ?? 'branchRequired',
        }
      : {}),
    ...(fields.note ? { note: 'noteTooLong' as const } : {}),
  };
}

function SessionGate() {
  const session = useSession();
  const t = useMessages();
  const [params] = useSearchParams();
  const chosen = useChosenBranch(session.chooseBranch);
  if (session.status === 'loading') {
    return <p>{t('shell.loading')}</p>;
  }
  if (session.status === 'locked') {
    // Reloaded while locked: there is no menu, so no name to show, only the password field.
    return (
      <>
        <SignOutForm />
        <Suspense fallback={null}>
          <SessionLock
            idleMinutes={idleMinutesOf(session.idle?.clock.idleLimitSeconds)}
            onUnlock={session.unlock}
            onNotYou={submitSignOut}
          />
        </Suspense>
      </>
    );
  }
  const support = buildSupportEmail();
  if (session.status === 'choose-branch' && session.chooser) {
    const chooser = session.chooser;
    const build = buildStatusBar();
    return (
      <>
        <SignOutForm />
        <ChooseBranchPage
          employee={chooser.employee}
          branches={chooser.branches.map((branch) => ({
            id: branch.id,
            code: branch.code,
            name: branch.name,
            division: branch.division?.name ?? null,
          }))}
          opening={chooser.opening ?? chosen.saving}
          lost={chooser.lost}
          failed={chooser.failed}
          defaultNotSaved={chosen.notSaved}
          onOpen={(branchId, choice) => void chosen.open(branchId, choice)}
          onSignOut={submitSignOut}
          {...(build?.environment ? { environment: build.environment } : {})}
          {...(build?.version ? { version: build.version } : {})}
          {...(support ? { supportEmail: support } : {})}
        />
      </>
    );
  }
  if (session.status === 'no-branch' && session.noBranch) {
    const view = session.noBranch;
    const request = view.access.request;
    const build = buildStatusBar();
    return (
      <>
        <SignOutForm />
        <NoBranchPage
          employee={view.employee}
          state={view.access.state}
          lostBranch={view.access.lostBranch}
          request={
            request
              ? {
                  branchText: request.branchText,
                  sentAt: request.sentAt,
                  answeredAt: request.answeredAt,
                  deskNote: request.deskNote,
                  branch: request.branch
                    ? {
                        id: request.branch.id,
                        code: request.branch.code,
                        name: request.branch.name,
                        division: request.branch.division?.name ?? null,
                      }
                    : null,
                }
              : null
          }
          sending={view.sending}
          sendFailed={view.sendFailed}
          fieldErrors={noBranchErrors(view.fieldErrors)}
          checking={view.checking}
          opening={view.opening}
          onSend={(values) => void session.requestBranchAccess(values)}
          onCheckAgain={() => void session.checkBranchAccess()}
          onOpen={(branchId) => void session.openAssignedBranch(branchId)}
          onSignOut={submitSignOut}
          {...(build?.environment ? { environment: build.environment } : {})}
          {...(build?.version ? { version: build.version } : {})}
          {...(support ? { supportEmail: support } : {})}
        />
      </>
    );
  }
  if (session.status === 'signed-out') {
    return (
      <SignedOut
        code={params.get('error')}
        reason={session.signedOutReason ?? reasonOf(params.get('reason'))}
      />
    );
  }
  return <Outlet />;
}

/** A supplier user starts at the portal home; the staff home widgets are not for them. */
function Home({ routes }: { routes: readonly WebRoute[] }) {
  const { status, menu } = useSession();
  const frame = status === 'ready' && menu ? partyFrame(menu) : null;
  return frame ? <Navigate to={frame.home} replace /> : <StaffHome routes={routes} />;
}

function StaffHome({ routes }: { routes: readonly WebRoute[] }) {
  const session = useSession();
  // Until it answers, and if it fails, the greeting comes from the menu.
  const context = useWorkingContext();
  const widgets = useMemo(() => homeWidgets(routes), [routes]);
  const menu = session.status === 'ready' ? session.menu : null;
  const prefs = useHomePreferences(menu ? `${menu.user.tenantId}:${menu.user.id}` : null);
  // A widget names a screen (`module.screen`), or one action on it when its read needs that action.
  const canUse = useCallback(
    (key: string) => (key.split('.').length === 3 ? allows(menu, key) : allowsScreen(menu, key)),
    [menu],
  );
  if (!menu) {
    return null;
  }
  return (
    <BranchZone>
      <MyHome
        greeting={homeGreeting(menu, context.data)}
        widgets={widgets}
        canUse={canUse}
        home={prefs.home}
        editable={prefs.editable}
        onSave={prefs.save}
      />
    </BranchZone>
  );
}

function GuardedRoute({ route }: { route: WebRoute }) {
  const session = useSession();
  const t = useMessages();
  if (
    session.status !== 'ready' ||
    !session.menu ||
    !routeAllowed(session.menu, route) ||
    !partyRouteAllowed(session.menu, route) ||
    !assignmentAllows(route, session.menu.assignment?.level)
  ) {
    return <AccessDenied code="AUTH-005" />;
  }
  const Page = loadPage(route);
  return (
    <BranchZoneGate>
      <Suspense fallback={<p>{t('shell.loading')}</p>}>
        <Page />
      </Suspense>
    </BranchZoneGate>
  );
}

/** Open to every signed-in user: it shows that user's own profile, so it carries no permission. */
function ProfileRoute({ routes }: { routes: readonly WebRoute[] }) {
  const t = useMessages();
  return (
    <BranchZone>
      <Suspense fallback={<p>{t('shell.loading')}</p>}>
        <ProfilePage routes={routes} />
      </Suspense>
    </BranchZone>
  );
}

/** Open to every signed-in user: it edits that user's own view, so it carries no permission. */
function LayoutRoute() {
  const t = useMessages();
  return (
    <Suspense fallback={<p>{t('shell.loading')}</p>}>
      <LayoutScreenPage />
    </Suspense>
  );
}

/** An unknown address inside the shell, with a way back to My Home. */
function NotFoundRoute() {
  const navigate = useNavigate();
  return <NotFoundPage onHome={() => void navigate('/')} />;
}

/** The shell, in a supplier user's colours when the session is one. */
function PartyShell({ routes }: { routes: readonly WebRoute[] }) {
  return (
    <PartyLayout>
      <ShellLayout routes={routes} />
    </PartyLayout>
  );
}

export function buildRoutes(routes: readonly WebRoute[]): RouteObject[] {
  return [
    {
      path: '/',
      element: <SessionGate />,
      errorElement: <RouteError />,
      children: [
        {
          element: <PartyShell routes={routes} />,
          children: [
            {
              index: true,
              handle: {
                home: true,
                title: { moduleKey: 'nav.home', screenKey: 'nav.home' },
              },
              element: <Home routes={routes} />,
            },
            ...routes.map((route) => ({
              path: route.path,
              handle: route,
              element: <GuardedRoute route={route} />,
            })),
            {
              path: 'profile',
              handle: {
                title: { moduleKey: 'shell.wordmark', screenKey: 'profile.title' },
              },
              element: <ProfileRoute routes={routes} />,
            },
            {
              path: 'settings/layout',
              handle: {
                ownsFrame: true,
                title: {
                  moduleKey: 'shell.wordmark',
                  screenKey: 'shell.layout.title',
                },
              },
              element: <LayoutRoute />,
            },
            {
              path: '*',
              handle: {
                notFound: true,
                title: {
                  moduleKey: 'shell.wordmark',
                  screenKey: 'shell.notFound.title',
                },
              },
              element: <NotFoundRoute />,
            },
          ],
        },
      ],
    },
  ];
}
