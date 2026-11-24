import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useMemo, useState } from 'react';
import { MyProfile, useLayout, useMessages } from '@loomtiq/ui/shell';
import type { WebRoute } from '../modules/registry';
import { useSession } from '../session/session';
import { usePreference } from './home-preferences';
import { navigationFor } from './navigation';

const ChangePassword = lazy(() => import('./change-password'));

const profileKey = ['auth', 'profile'] as const;

/** The client loads on demand, so the contract's full zod stays off the sign-in path. */
const client = () => import('../session/profile');

/** Route chunk: My profile, with the user's own preferences. */
export default function ProfilePage({ routes }: { routes: readonly WebRoute[] }) {
  const t = useMessages();
  const session = useSession();
  const layout = useLayout();
  const queryClient = useQueryClient();
  const menu = session.status === 'ready' ? session.menu : null;
  const user = menu?.user;
  const startOn = usePreference(user ? `${user.tenantId}:${user.id}` : null, 'startOn');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const profile = useQuery({
    queryKey: profileKey,
    queryFn: async () => (await client()).readProfile(),
    enabled: menu !== null,
  });
  // The screens the user holds, by name, to start on.
  const startOptions = useMemo(
    () =>
      menu
        ? navigationFor(menu, routes).flatMap((group) =>
            group.links.map((link) => ({ key: link.key, label: t(link.labelKey) })),
          )
        : [],
    [menu, routes, t],
  );
  if (!menu) {
    return null;
  }
  const refresh = () => queryClient.invalidateQueries({ queryKey: profileKey });
  return (
    <>
      <MyProfile
        state={
          profile.data
            ? {
                kind: 'ready',
                profile: {
                  ...profile.data,
                  displayName: menu.user.displayName ?? menu.user.loginId,
                },
              }
            : profile.isError
              ? { kind: 'failed' }
              : { kind: 'loading' }
        }
        onRetry={() => void profile.refetch()}
        theme={layout.config.theme}
        onTheme={(theme) => layout.update({ theme })}
        density={layout.config.density}
        onDensity={(density) => layout.update({ density })}
        startOn={startOn.value ?? null}
        startOptions={startOptions}
        onStartOn={(key) => void startOn.save(key).catch(() => undefined)}
        onDefaultBranch={async (branchId) => {
          const answer = await (await client()).setDefaultBranch(branchId);
          if (answer.ok) {
            void refresh();
            return { ok: true };
          }
          return { ok: false, message: answer.message ?? t('profile.branchNotSaved') };
        }}
        onChangePassword={() => setPasswordOpen(true)}
        onSignOutEverywhere={async () => {
          const ended = await (await client()).endOtherSessions();
          void refresh();
          return ended === null ? { ok: false } : { ok: true, ended };
        }}
      />
      {passwordOpen ? (
        <Suspense fallback={null}>
          <ChangePassword
            onChanged={() => {
              setPasswordOpen(false);
              void refresh();
            }}
            onClose={() => setPasswordOpen(false)}
          />
        </Suspense>
      ) : null}
    </>
  );
}
