import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import {
  branchCalendarDateToUtc,
  branchPlainDate,
  Button,
  EntityDrawer,
  ErrorState,
  Input,
  PlainDateField,
  Select,
  StatusChip,
  screenActions,
  type ActionGrant,
  type ChipTone,
} from '@loomtiq/ui/form';
import { DataGrid } from '@loomtiq/ui/grid';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import {
  SECURITY_ACTIVITIES,
  type SecurityActivity,
  type SecurityEvent,
  type SecurityEventPage,
  type SecurityEventQuery,
  type SecurityLogApi,
} from './security-log-api';

/** The range may be at most 92 days. */
export const SECURITY_LOG_MAX_DAYS = 92;
const ANY = 'any';

const ACTIVITY: Record<SecurityActivity, { key: MessageKey; tone: ChipTone }> = {
  login: { key: 'audit.security.activity.login', tone: 'info' },
  logout: { key: 'audit.security.activity.logout', tone: 'info' },
  'password-change': { key: 'audit.security.activity.password-change', tone: 'warning' },
  'branch-change': { key: 'audit.security.activity.branch-change', tone: 'info' },
  'year-change': { key: 'audit.security.activity.year-change', tone: 'info' },
  'session-termination': { key: 'audit.security.activity.session-termination', tone: 'error' },
  'access-change': { key: 'audit.security.activity.access-change', tone: 'warning' },
  'exit-restriction': { key: 'audit.security.activity.exit-restriction', tone: 'error' },
  activity: { key: 'audit.security.activity.activity', tone: 'neutral' },
  'failed-login': { key: 'audit.security.activity.failed-login', tone: 'error' },
};

export interface SecurityLogScreenProps {
  api: SecurityLogApi;
  grants: readonly ActionGrant[];
}

/** `from` and `to` are branch calendar days (`YYYY-MM-DD`), both included. */
interface Filters {
  from: string;
  to: string;
  employeeCode: string;
  activity: SecurityActivity | typeof ANY;
}

type Load =
  | { kind: 'loading'; page: SecurityEventPage | null }
  | { kind: 'failed'; code: string | null }
  | { kind: 'ready'; page: SecurityEventPage };

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function startOfDay(date: string, timeZone: string): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return branchCalendarDateToUtc(year, month, day, timeZone);
}

function daysBetween(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
}

/** Why a range of branch days cannot be asked for, or null when it can. Both days count. */
export function securityRangeProblem(
  from: string,
  to: string,
):
  | 'audit.security.error.datesRequired'
  | 'audit.security.error.order'
  | 'audit.security.error.range'
  | null {
  if (!from || !to) {
    return 'audit.security.error.datesRequired';
  }
  if (to < from) {
    return 'audit.security.error.order';
  }
  if (daysBetween(from, to) + 1 > SECURITY_LOG_MAX_DAYS) {
    return 'audit.security.error.range';
  }
  return null;
}

/** The instants for a range of branch days: from the first midnight to the last millisecond. */
function instants(filters: Filters, timeZone: string): { from: string; to: string } {
  const nextMidnight = Date.parse(startOfDay(addDays(filters.to, 1), timeZone));
  return {
    from: startOfDay(filters.from, timeZone),
    to: new Date(nextMidnight - 1).toISOString(),
  };
}

function defaultFilters(timeZone: string): Filters {
  const today = branchPlainDate(new Date(), timeZone);
  return { from: addDays(today, -6), to: today, employeeCode: '', activity: ANY };
}

/** Read-only view of the ten security events. No entry can be changed. */
export function SecurityLogScreen({ api, grants }: SecurityLogScreenProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const { timeZone } = clock;
  const clockRef = useRef(clock);
  clockRef.current = clock;
  // Stable per branch zone, so the grid's columns are not rebuilt on every render.
  const formatDateTime = useCallback(
    (input: string) => clockRef.current.formatDateTime(input),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt only when the branch zone changes; the clock is read through its ref
    [timeZone],
  );
  const [draft, setDraft] = useState<Filters>(() => defaultFilters(timeZone));
  const [applied, setApplied] = useState<Filters>(draft);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<SecurityEventQuery['pageSize']>(50);
  const [load, setLoad] = useState<Load>({ kind: 'loading', page: null });
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [selected, setSelected] = useState<SecurityEvent | null>(null);
  const request = useRef(0);
  const allowed = screenActions(grants, 'audit', 'security-events').view;

  const read = useCallback(async () => {
    if (!allowed) {
      return;
    }
    request.current += 1;
    const mine = request.current;
    setLoad((current) => ({
      kind: 'loading',
      page: current.kind === 'failed' ? null : current.page,
    }));
    const code = applied.employeeCode.trim();
    try {
      const result = await api.listEvents({
        ...instants(applied, timeZone),
        employeeCode: code || undefined,
        activity: applied.activity === ANY ? undefined : applied.activity,
        page,
        pageSize,
      });
      if (mine !== request.current) {
        return;
      }
      setLoad(
        result.ok
          ? { kind: 'ready', page: result.data }
          : { kind: 'failed', code: result.failure.code },
      );
    } catch {
      if (mine === request.current) {
        setLoad({ kind: 'failed', code: null });
      }
    }
  }, [allowed, api, applied, page, pageSize, timeZone]);

  useEffect(() => {
    void read();
  }, [read]);

  const activityLabel = useCallback(
    (activity: string) =>
      t(
        Object.hasOwn(ACTIVITY, activity)
          ? ACTIVITY[activity as SecurityActivity].key
          : 'audit.security.activity.other',
      ),
    [t],
  );

  const employeeLabel = useCallback(
    (row: SecurityEvent) => {
      if (row.employeeCode) {
        return row.employeeName ? `${row.employeeCode} · ${row.employeeName}` : row.employeeCode;
      }
      // Only a failed sign-in can carry a code nobody knows; other events are not about one person.
      return row.activity === 'failed-login' ? t('audit.security.unknownEmployee') : '—';
    },
    [t],
  );

  const columns = useMemo<ColDef<SecurityEvent>[]>(
    () => [
      { field: 'at', headerName: t('audit.security.column.at'), type: 'dateTime', flex: 1 },
      {
        colId: 'employee',
        headerName: t('audit.security.column.employee'),
        valueGetter: (params) => (params.data ? employeeLabel(params.data) : ''),
        flex: 1,
      },
      {
        field: 'activity',
        headerName: t('audit.security.column.activity'),
        flex: 1,
        cellRenderer: (params: ICellRendererParams<SecurityEvent>) => {
          const activity = params.data?.activity ?? '';
          const tone = Object.hasOwn(ACTIVITY, activity)
            ? ACTIVITY[activity as SecurityActivity].tone
            : 'neutral';
          return <StatusChip tone={tone}>{activityLabel(activity)}</StatusChip>;
        },
      },
      { field: 'detail', headerName: t('audit.security.column.detail'), flex: 2 },
      {
        colId: 'actions',
        headerName: t('audit.security.column.actions'),
        sortable: false,
        cellRenderer: (params: ICellRendererParams<SecurityEvent>) =>
          params.data ? (
            <Button
              aria-label={t('audit.security.detailsFor', {
                activity: activityLabel(params.data.activity),
                when: formatDateTime(params.data.at),
              })}
              onClick={() => {
                setSelected(params.data ?? null);
              }}
            >
              {t('audit.security.details')}
            </Button>
          ) : null,
      },
    ],
    [activityLabel, employeeLabel, formatDateTime, t],
  );

  function apply() {
    const found = securityRangeProblem(draft.from, draft.to);
    setProblem(found);
    if (found) {
      return;
    }
    setPage(1);
    setApplied(draft);
  }

  if (!allowed) {
    return <p role="alert">{t('audit.security.noAccess')}</p>;
  }

  const shownPage = load.kind === 'failed' ? null : load.page;

  return (
    <>
      <header>
        <h1>{t('audit.security.title')}</h1>
        <StatusChip tone="neutral">{t('audit.security.readOnly')}</StatusChip>
        <p>{t('audit.security.readOnlyLine')}</p>
      </header>
      <form
        noValidate
        aria-label={t('audit.security.filters')}
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
      >
        {problem === 'audit.security.error.datesRequired' ? <p role="alert">{t(problem)}</p> : null}
        <PlainDateField
          name="from"
          labelKey="audit.security.filter.from"
          required
          value={draft.from}
          onChange={(from) => {
            setDraft({ ...draft, from: from ?? '' });
          }}
        />
        <PlainDateField
          name="to"
          labelKey="audit.security.filter.to"
          required
          value={draft.to}
          error={
            problem === 'audit.security.error.order' || problem === 'audit.security.error.range'
              ? t(problem, { days: SECURITY_LOG_MAX_DAYS })
              : undefined
          }
          onChange={(to) => {
            setDraft({ ...draft, to: to ?? '' });
          }}
        />
        {/* Enter applies only from here: in the date and activity pickers it also picks the value,
            and applying in that same event would send the filters from before the pick. */}
        <label
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              apply();
            }
          }}
        >
          {t('audit.security.filter.employee')}
          <Input
            aria-label={t('audit.security.filter.employee')}
            value={draft.employeeCode}
            onChange={(employeeCode) => {
              setDraft({ ...draft, employeeCode });
            }}
          />
        </label>
        <label>
          {t('audit.security.filter.activity')}
          <Select
            aria-label={t('audit.security.filter.activity')}
            value={draft.activity}
            options={[
              { value: ANY, label: t('audit.security.filter.anyActivity') },
              ...SECURITY_ACTIVITIES.map((activity) => ({
                value: activity,
                label: t(ACTIVITY[activity].key),
              })),
            ]}
            onChange={(activity) => {
              setDraft({ ...draft, activity });
            }}
          />
        </label>
        <Button primary onClick={apply}>
          {t('audit.security.apply')}
        </Button>
      </form>
      {load.kind === 'failed' ? (
        <ErrorState
          titleKey={load.code ? 'audit.security.loadFailedCode' : 'audit.security.loadFailed'}
          titleVars={load.code ? { code: load.code } : undefined}
          onRetry={() => void read()}
        />
      ) : load.kind === 'ready' && load.page.rows.length === 0 ? (
        <p>{t('audit.security.empty')}</p>
      ) : null}
      {load.kind === 'failed' ? null : (
        <DataGrid<SecurityEvent>
          rows={shownPage?.rows ?? []}
          columnDefs={columns}
          showSelection={false}
          busy={load.kind === 'loading'}
          getRowId={(params) => params.data.id}
          paging={{
            page,
            pageSize,
            total: shownPage?.total ?? 0,
            entityLabel: t('audit.security.entity'),
            onPageChange: setPage,
            onPageSizeChange: (size) => {
              setPage(1);
              setPageSize(size);
            },
          }}
        />
      )}
      <EntityDrawer
        open={selected !== null}
        mode="edit"
        width={640}
        readOnly
        titleKey="audit.security.detailTitle"
        onClose={() => {
          setSelected(null);
        }}
      >
        {selected ? (
          <>
            <dl>
              <dt>{t('audit.security.column.at')}</dt>
              <dd>{clock.formatDateTime(selected.at)}</dd>
              <dt>{t('audit.security.column.employee')}</dt>
              <dd>{employeeLabel(selected)}</dd>
              <dt>{t('audit.security.column.activity')}</dt>
              <dd>{activityLabel(selected.activity)}</dd>
              <dt>{t('audit.security.column.detail')}</dt>
              <dd>{selected.detail}</dd>
              <dt>{t('audit.security.client.ip')}</dt>
              <dd>{selected.client?.ip ?? '—'}</dd>
              <dt>{t('audit.security.client.userAgent')}</dt>
              <dd>{selected.client?.userAgent ?? '—'}</dd>
            </dl>
            {selected.changes.length === 0 ? (
              <p>{t('audit.security.noChanges')}</p>
            ) : (
              <table aria-label={t('audit.security.changes')}>
                <thead>
                  <tr>
                    <th scope="col">{t('audit.security.change.field')}</th>
                    <th scope="col">{t('audit.security.change.before')}</th>
                    <th scope="col">{t('audit.security.change.after')}</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.changes.map((change, index) => (
                    <tr key={`${change.label}-${String(index)}`}>
                      <th scope="row">{change.label}</th>
                      <td>{change.before ?? '—'}</td>
                      <td>{change.after ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        ) : null}
      </EntityDrawer>
    </>
  );
}
