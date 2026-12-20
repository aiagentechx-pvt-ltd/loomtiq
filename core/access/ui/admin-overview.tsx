import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { PolicyView, RoleData } from '@loomtiq/contracts';
import { Button, StatusChip, formatPlainDate, type ActionGrant } from '@loomtiq/ui/form';
import { translate, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { AdminPage, UserAdminApi } from './admin-api';
import type { PlanApi, PlanUsage } from './plan-api';
import { FEATURE, STATE } from './plan-usage-screen';
import type { PolicyApi } from './policy-api';

/** The screens the overview links to. The host turns each into a route. */
export type OverviewTarget = 'users' | 'roles' | 'security' | 'plan';

export interface AdminOverviewProps {
  /** Reads the user and role lists, as the Users and Roles screens do. */
  admin: Pick<UserAdminApi, 'listUsers' | 'listRoles'>;
  plan: PlanApi;
  policy: PolicyApi;
  grants: readonly ActionGrant[];
  onOpen: (target: OverviewTarget) => void;
}

type Read<T> = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; data: T };

/** One block's read. Each block loads, fails and retries on its own. */
function useRead<T>(enabled: boolean, read: () => Promise<{ ok: true; data: T } | { ok: false }>) {
  const [state, setState] = useState<Read<T>>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // The read is rebuilt on each render; the attempt counter is what asks again.
  const readRef = useRef(read);
  readRef.current = read;
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;
    setState({ kind: 'loading' });
    readRef.current().then(
      (result) => {
        if (!cancelled) {
          setState(result.ok ? { kind: 'ready', data: result.data } : { kind: 'failed' });
        }
      },
      () => {
        if (!cancelled) {
          setState({ kind: 'failed' });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, attempt]);
  const retry = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);
  return { state, retry };
}

/** The user holds some action on the access screen named, so its block may show. */
function holds(grants: readonly ActionGrant[], menu: string): boolean {
  return grants.some(
    (grant) => grant.module === 'access' && grant.menu === menu && grant.actions.length > 0,
  );
}

function userCount(count: number): string {
  return count === 1
    ? translate('access.matrix.oneUser')
    : translate('access.matrix.users', { count: String(count) });
}

const LIST = { page: 1, sortField: 'name', sortDirection: 'asc' } as const;

/** The Administration landing page: figures and summaries from the screens behind it. */
export function AdminOverview({ admin, plan, policy, grants, onOpen }: AdminOverviewProps) {
  const t = useMessages();
  const canUsers = holds(grants, 'users');
  const canRoles = holds(grants, 'roles');
  const canPlan = holds(grants, 'plan');
  const canPolicy = holds(grants, 'policy');
  const users = useRead<AdminPage<unknown>>(canUsers, () =>
    admin.listUsers({ ...LIST, status: 'active', pageSize: 25 }),
  );
  const roles = useRead<AdminPage<RoleData>>(canRoles, () =>
    admin.listRoles({ ...LIST, status: 'active', pageSize: 100 }),
  );
  const planRead = useRead<PlanUsage>(canPlan, () => plan.readPlan());
  const policyRead = useRead<PolicyView>(canPolicy, () => policy.readPolicy(null));

  const resource = (kind: string) =>
    planRead.state.kind === 'ready'
      ? planRead.state.data.resources.find((item) => item.kind === kind)
      : undefined;

  const tiles: ReactNode[] = [];
  if (canUsers) {
    tiles.push(
      <Tile
        key="users"
        label={t('nav.administration.users')}
        read={users}
        value={(data) => String(data.activeCount)}
        status={(data) => t('access.overview.inactive', { count: data.inactiveCount })}
      />,
    );
  }
  if (canRoles) {
    tiles.push(
      <Tile
        key="roles"
        label={t('nav.administration.roles')}
        read={roles}
        value={(data) => String(data.activeCount)}
        status={(data) => t('access.overview.inactive', { count: data.inactiveCount })}
      />,
    );
  }
  if (canPlan) {
    for (const kind of ['named-user', 'site'] as const) {
      tiles.push(
        <Tile
          key={kind}
          label={t(
            kind === 'site' ? 'access.plan.resource.site' : 'access.plan.resource.named-user',
          )}
          read={planRead}
          value={() => {
            const item = resource(kind);
            if (!item) {
              return t('access.policy.unavailable');
            }
            return item.limit === null
              ? String(item.inUse)
              : t('access.overview.ofLimit', { used: item.inUse, limit: item.limit });
          }}
          status={() => {
            const item = resource(kind);
            if (!item || item.limit === null) {
              return t('access.plan.noLimit');
            }
            return item.inUse >= item.limit
              ? t('access.plan.limitReached')
              : t('access.overview.left', { count: item.limit - item.inUse });
          }}
          meter={() => {
            const item = resource(kind);
            return item && item.limit !== null && item.limit > 0
              ? { inUse: item.inUse, limit: item.limit }
              : null;
          }}
        />,
      );
    }
  }

  return (
    <div className="lq-overview">
      {tiles.length > 0 ? <div className="lq-overview-tiles">{tiles}</div> : null}
      <div className="lq-overview-cards">
        {canRoles ? (
          <Card
            title={t('nav.administration.roles')}
            read={roles}
            onOpen={() => {
              onOpen('roles');
            }}
          >
            {(data) => (
              <ul className="lq-ruled-list lq-overview-list">
                {[...data.rows]
                  .sort((left, right) => (right.userCount ?? 0) - (left.userCount ?? 0))
                  .slice(0, 5)
                  .map((role) => (
                    <li key={role.id}>
                      <span className="lq-grow">{role.name}</span>
                      <span className="lq-nav-count">{userCount(role.userCount ?? 0)}</span>
                    </li>
                  ))}
              </ul>
            )}
          </Card>
        ) : null}
        {canPolicy ? (
          <Card
            title={t('nav.administration.security')}
            read={policyRead}
            onOpen={() => {
              onOpen('security');
            }}
          >
            {(view) => (
              <ul className="lq-ruled-list lq-overview-list">
                {SECURITY.map((row) => {
                  const value = view.values[row.name]?.value;
                  return (
                    <li key={row.name}>
                      <span className="lq-grow lq-section-note">{t(row.labelKey)}</span>
                      <span>{securityValueText(row, value, t)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        ) : null}
        {canPlan ? (
          <Card
            title={t('nav.administration.plan')}
            read={planRead}
            onOpen={() => {
              onOpen('plan');
            }}
          >
            {(data) => (
              <ul className="lq-ruled-list lq-overview-list">
                <li>
                  <span className="lq-grow lq-section-note">{t('access.plan.field.plan')}</span>
                  <span>{data.planCode}</span>
                </li>
                <li>
                  <span className="lq-grow lq-section-note">{t('access.plan.field.state')}</span>
                  <StatusChip tone={STATE[data.state].tone}>{t(STATE[data.state].key)}</StatusChip>
                </li>
                <li>
                  <span className="lq-grow lq-section-note">{t('access.plan.field.validTo')}</span>
                  <span>
                    {data.validTo ? formatPlainDate(data.validTo) : t('access.plan.noEndDate')}
                  </span>
                </li>
                <li>
                  <span className="lq-grow lq-section-note">{t('access.plan.modules')}</span>
                  <span>
                    {data.isDefault
                      ? t('access.plan.allModules')
                      : data.features
                          .map((feature) => t(FEATURE[feature] ?? 'access.plan.feature.other'))
                          .join(', ')}
                  </span>
                </li>
              </ul>
            )}
          </Card>
        ) : null}
      </div>
    </div>
  );
}

const SECURITY: readonly {
  name: string;
  labelKey: MessageKey;
  unitKey?: MessageKey;
  /** A setting nothing reads yet shows why instead of on or off. */
  turnedOffReasonKey?: MessageKey;
}[] = [
  {
    name: 'idleMinutes',
    labelKey: 'access.policy.field.idleMinutes',
    unitKey: 'access.policy.unit.minutes',
  },
  {
    name: 'password.minLength',
    labelKey: 'access.policy.field.password.minLength',
    unitKey: 'access.policy.unit.characters',
  },
  {
    name: 'throttle.attempts',
    labelKey: 'access.policy.field.throttle.attempts',
    unitKey: 'access.policy.unit.wrongPasswords',
  },
  {
    name: 'mfa.requiredForPrivileged',
    labelKey: 'access.policy.group.mfa',
    turnedOffReasonKey: 'access.policy.turnedOff.mfa.requiredForPrivileged',
  },
];

type SecurityRow = (typeof SECURITY)[number];

/** What a security row shows: why it is off, that it did not load, on or off, or the value. */
function securityValueText(
  row: SecurityRow,
  value: PolicyView['values'][string]['value'] | undefined,
  t: ReturnType<typeof useMessages>,
): string {
  if (row.turnedOffReasonKey) return t(row.turnedOffReasonKey);
  if (value === undefined) return t('access.policy.unavailable');
  if (typeof value === 'boolean') return t(value ? 'access.overview.on' : 'access.overview.off');
  if (row.unitKey) return t('access.overview.value', { value, unit: t(row.unitKey) });
  return String(value);
}

/** "Did not load" and a retry, in the block's own space. */
function DidNotLoad({ onRetry }: { onRetry: () => void }) {
  const t = useMessages();
  return (
    <p className="lq-overview-failed">
      <span>{t('access.overview.didNotLoad')}</span>
      <Button kind="link" onClick={onRetry}>
        {t('access.overview.retry')}
      </Button>
    </p>
  );
}

function Tile<T>({
  label,
  read,
  value,
  status,
  meter,
}: {
  label: string;
  read: { state: Read<T>; retry: () => void };
  value: (data: T) => string;
  status: (data: T) => string;
  meter?: (data: T) => { inUse: number; limit: number } | null;
}) {
  const t = useMessages();
  const { state } = read;
  const bar = state.kind === 'ready' ? meter?.(state.data) : null;
  const percent = bar ? Math.min(100, Math.round((bar.inUse / bar.limit) * 100)) : 0;
  return (
    <section
      aria-label={label}
      aria-busy={state.kind === 'loading' || undefined}
      className="lq-tile"
    >
      <h2>{label}</h2>
      {state.kind === 'failed' ? (
        <DidNotLoad onRetry={read.retry} />
      ) : state.kind === 'loading' ? (
        <p className="lq-tile-value lq-section-note">{t('list.loading')}</p>
      ) : (
        <>
          <p className="lq-tile-value">
            <span>{value(state.data)}</span>{' '}
            <span className="lq-section-note">{status(state.data)}</span>
          </p>
          {bar ? (
            <span
              className="lq-meter"
              role="img"
              aria-label={t('access.plan.used', { percent })}
              data-full={bar.inUse >= bar.limit || undefined}
            >
              <span style={{ width: `${percent}%` }} />
            </span>
          ) : null}
        </>
      )}
    </section>
  );
}

function Card<T>({
  title,
  read,
  onOpen,
  children,
}: {
  title: string;
  read: { state: Read<T>; retry: () => void };
  onOpen: () => void;
  children: (data: T) => ReactNode;
}) {
  const t = useMessages();
  const { state } = read;
  return (
    <section
      aria-label={title}
      aria-busy={state.kind === 'loading' || undefined}
      className="lq-plan-card"
    >
      <div className="lq-heading-row">
        <h2>{title}</h2>
        <span className="lq-grow" />
        <Button
          kind="link"
          aria-label={t('access.overview.openScreen', { screen: title })}
          onClick={onOpen}
        >
          {t('access.overview.open')}
        </Button>
      </div>
      {state.kind === 'failed' ? (
        <DidNotLoad onRetry={read.retry} />
      ) : state.kind === 'loading' ? (
        <p className="lq-section-note">{t('list.loading')}</p>
      ) : (
        children(state.data)
      )}
    </section>
  );
}
