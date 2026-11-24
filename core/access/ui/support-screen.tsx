import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import {
  Button,
  EntityDrawer,
  ErrorState,
  LookupSelect,
  Select,
  StatusChip,
  Tabs,
  TextField,
  type ActionGrant,
} from '@loomtiq/ui/form';
import { DataGrid } from '@loomtiq/ui/grid';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { placeFailure } from './failure';
import { RaiseTicketForm, type SupportModuleChoice } from './raise-ticket-form';
import {
  TICKET_STATUSES,
  conflictTicket,
  type SupportApi,
  type Ticket,
  type TicketQuery,
  type TicketStatus,
} from './support-api';
import { CATEGORY_KEY, PRIORITY, STATUS, statusKey, useSizeLabel } from './support-labels';

export type { SupportModuleChoice } from './raise-ticket-form';

const ANY = 'any';
const STATUS_FIELDS = ['status', 'note'] as const;
type StatusField = (typeof STATUS_FIELDS)[number];

export interface SupportScreenProps {
  api: SupportApi;
  grants: readonly ActionGrant[];
  /** The modules the person can raise a ticket about. */
  modules: readonly SupportModuleChoice[];
  /** The ticket being raised has unsaved input. */
  onDirtyChange?: (dirty: boolean) => void;
  /** The page is asking to leave while the ticket being raised has unsaved input. */
  leaving?: boolean;
  onLeavingStay?: () => void;
  onLeavingLeave?: () => void;
}

type View = 'raise' | 'mine' | 'desk';

function has(grants: readonly ActionGrant[], menu: string, action: string): boolean {
  return grants.some(
    (grant) => grant.module === 'support' && grant.menu === menu && grant.actions.includes(action),
  );
}

/** Raise a ticket, follow your own, and, for the support desk, work on everyone's. */
export function SupportScreen({
  api,
  grants,
  modules,
  onDirtyChange,
  leaving = false,
  onLeavingStay,
  onLeavingLeave,
}: SupportScreenProps) {
  const t = useMessages();
  const rights = useMemo(() => {
    const mine = has(grants, 'tickets', 'view');
    return {
      raise: has(grants, 'tickets', 'save'),
      mine,
      // Listing every ticket goes through the tickets route, so it needs both rights.
      desk: mine && has(grants, 'desk', 'view'),
      deskEdit: has(grants, 'desk', 'edit'),
    };
  }, [grants]);
  const views = (
    [
      { key: 'raise', labelKey: 'support.view.raise', allowed: rights.raise },
      { key: 'mine', labelKey: 'support.view.mine', allowed: rights.mine },
      { key: 'desk', labelKey: 'support.view.desk', allowed: rights.desk },
    ] as const
  ).filter((item) => item.allowed);
  const [view, setView] = useState<View | null>(views[0]?.key ?? null);

  useEffect(() => {
    // The page asks to leave only for a draft, so show it: saving from the dialog may refuse it.
    if (leaving && rights.raise) {
      setView('raise');
    }
  }, [leaving, rights.raise]);

  if (!view) {
    return <p role="alert">{t('support.noAccess')}</p>;
  }

  const moduleLabel = (id: string) =>
    modules.find((item) => item.id === id)?.label ?? t('support.otherModule');

  return (
    <>
      <Tabs
        aria-label={t('support.views')}
        items={views.map((item) => ({ key: item.key, label: t(item.labelKey) }))}
        active={view}
        onChange={(key) => {
          setView(views.find((item) => item.key === key)?.key ?? view);
        }}
      />
      {rights.raise ? (
        // Kept mounted while another tab is open, so the draft and its uploads survive.
        <div hidden={view !== 'raise'}>
          <RaiseTicketForm
            api={api}
            modules={modules}
            onDirtyChange={onDirtyChange}
            leaving={leaving}
            onLeavingStay={onLeavingStay}
            onLeavingLeave={onLeavingLeave}
          />
        </div>
      ) : null}
      {view === 'raise' ? null : (
        <TicketList
          key={view}
          api={api}
          scope={view === 'desk' ? 'all' : 'mine'}
          canChangeStatus={view === 'desk' && rights.deskEdit}
          moduleLabel={moduleLabel}
        />
      )}
    </>
  );
}

type Load =
  | { kind: 'loading'; rows: Ticket[]; total: number }
  | { kind: 'failed'; code: string | null }
  | { kind: 'ready'; rows: Ticket[]; total: number };

function TicketList({
  api,
  scope,
  canChangeStatus,
  moduleLabel,
}: {
  api: SupportApi;
  scope: TicketQuery['scope'];
  canChangeStatus: boolean;
  moduleLabel: (id: string) => string;
}) {
  const t = useMessages();
  const [status, setStatus] = useState<TicketStatus | typeof ANY>(ANY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<TicketQuery['pageSize']>(25);
  const [load, setLoad] = useState<Load>({ kind: 'loading', rows: [], total: 0 });
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const request = useRef(0);
  /** The ticket open in the panel, read when an answer arrives after the panel closed. */
  const openId = useRef<string | null>(null);
  openId.current = selected?.id ?? null;

  const read = useCallback(async (): Promise<Ticket[] | null> => {
    request.current += 1;
    const mine = request.current;
    setLoad((current) => ({
      kind: 'loading',
      rows: current.kind === 'failed' ? [] : current.rows,
      total: current.kind === 'failed' ? 0 : current.total,
    }));
    try {
      const result = await api.listTickets({
        scope,
        status: status === ANY ? undefined : status,
        page,
        pageSize,
      });
      // A late answer to an earlier filter or page is dropped.
      if (mine !== request.current) {
        return null;
      }
      if (!result.ok) {
        setLoad({ kind: 'failed', code: result.failure.code });
        return null;
      }
      setLoad({ kind: 'ready', rows: result.data.rows, total: result.data.total });
      return result.data.rows;
    } catch {
      if (mine === request.current) {
        setLoad({ kind: 'failed', code: null });
      }
      return null;
    }
  }, [api, scope, status, page, pageSize]);

  useEffect(() => {
    void read();
  }, [read]);

  const columns = useMemo<ColDef<Ticket>[]>(
    () => [
      { field: 'number', headerName: t('support.column.number'), flex: 1 },
      ...(scope === 'all'
        ? [
            {
              colId: 'employee',
              headerName: t('support.column.employee'),
              flex: 1,
              valueGetter: (params: { data?: Ticket }) =>
                params.data
                  ? t('support.employee', {
                      code: params.data.employee.code,
                      name: params.data.employee.name,
                    })
                  : '',
            } satisfies ColDef<Ticket>,
          ]
        : []),
      { field: 'createdAt', headerName: t('support.column.raised'), type: 'dateTime', flex: 1 },
      {
        colId: 'module',
        headerName: t('support.field.module'),
        flex: 1,
        valueGetter: (params) => (params.data ? moduleLabel(params.data.module) : ''),
      },
      {
        colId: 'category',
        headerName: t('support.field.category'),
        flex: 1,
        valueGetter: (params) => (params.data ? t(CATEGORY_KEY[params.data.category]) : ''),
      },
      {
        colId: 'priority',
        headerName: t('support.field.priority'),
        flex: 1,
        cellRenderer: (params: ICellRendererParams<Ticket>) =>
          params.data ? (
            <StatusChip tone={PRIORITY[params.data.priority].tone}>
              {t(PRIORITY[params.data.priority].key)}
            </StatusChip>
          ) : null,
      },
      {
        colId: 'status',
        headerName: t('support.column.status'),
        flex: 1,
        cellRenderer: (params: ICellRendererParams<Ticket>) =>
          params.data ? (
            <StatusChip tone={STATUS[params.data.status].tone}>
              {t(STATUS[params.data.status].key)}
            </StatusChip>
          ) : null,
      },
      {
        colId: 'actions',
        headerName: t('support.column.actions'),
        sortable: false,
        cellRenderer: (params: ICellRendererParams<Ticket>) =>
          params.data ? (
            <Button
              onClick={() => {
                setMessage(null);
                setSelected(params.data ?? null);
              }}
            >
              {t('support.open', { number: params.data.number })}
            </Button>
          ) : null,
      },
    ],
    [moduleLabel, scope, t],
  );

  return (
    <>
      {message ? <p role="status">{message}</p> : null}
      <label>
        {t('support.filter.status')}
        <Select
          aria-label={t('support.filter.status')}
          value={status}
          options={[
            { value: ANY, label: t('support.filter.anyStatus') },
            ...TICKET_STATUSES.map((item) => ({ value: item, label: t(STATUS[item].key) })),
          ]}
          onChange={(next) => {
            setPage(1);
            setStatus(next);
          }}
        />
      </label>
      {load.kind === 'failed' ? (
        <ErrorState
          titleKey={load.code ? 'support.loadFailedCode' : 'support.loadFailed'}
          titleVars={load.code ? { code: load.code } : undefined}
          onRetry={() => void read()}
        />
      ) : (
        <>
          {load.kind === 'ready' && load.rows.length === 0 ? <p>{t('support.empty')}</p> : null}
          <DataGrid<Ticket>
            rows={load.rows}
            columnDefs={columns}
            showSelection={false}
            busy={load.kind === 'loading'}
            getRowId={(params) => params.data.id}
            paging={{
              page,
              pageSize,
              total: load.total,
              entityLabel: t('support.entity'),
              onPageChange: setPage,
              onPageSizeChange: (size) => {
                setPage(1);
                setPageSize(size);
              },
            }}
          />
        </>
      )}
      <EntityDrawer
        open={selected !== null}
        mode="edit"
        width={640}
        readOnly
        titleKey="support.detailTitle"
        onClose={() => {
          setSelected(null);
        }}
      >
        {selected ? (
          <TicketDetail
            key={selected.id}
            api={api}
            ticket={selected}
            canChangeStatus={canChangeStatus}
            moduleLabel={moduleLabel}
            onChanged={(ticket) => {
              // A panel closed while the save ran stays closed.
              if (openId.current === ticket.id) {
                setSelected(ticket);
              }
              setMessage(t('support.statusSaved', { number: ticket.number }));
              void read();
            }}
            onConflict={(server) => {
              const id = openId.current;
              if (server && id === server.id) {
                setSelected(server);
              }
              void read().then((rows) => {
                const fresh = rows?.find((row) => row.id === id);
                if (!server && fresh && openId.current === fresh.id) {
                  setSelected(fresh);
                }
              });
            }}
          />
        ) : null}
      </EntityDrawer>
    </>
  );
}

function TicketDetail({
  api,
  ticket,
  canChangeStatus,
  moduleLabel,
  onChanged,
  onConflict,
}: {
  api: SupportApi;
  ticket: Ticket;
  canChangeStatus: boolean;
  moduleLabel: (id: string) => string;
  onChanged: (ticket: Ticket) => void;
  /** Someone else changed the ticket: show it as it now is. `server` is null when not sent. */
  onConflict: (server: Ticket | null) => void;
}) {
  const t = useMessages();
  const clock = useBranchClock();
  const sizeLabel = useSizeLabel();
  const [status, setStatus] = useState<TicketStatus>(ticket.status);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Partial<Record<StatusField, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const none = t('support.none');

  async function save() {
    if (saving) {
      return;
    }
    // Checked against the ticket as shown, which after a conflict is the newer one.
    if (status === ticket.status) {
      setErrors({ status: t('support.error.sameStatus') });
      return;
    }
    setSaving(true);
    setErrors({});
    setProblem(null);
    try {
      const result = await api.changeStatus(ticket.id, {
        status,
        note: note.trim(),
        version: ticket.version,
      });
      if (result.ok) {
        setNote('');
        onChanged(result.data);
        return;
      }
      if (result.failure.code === 'WRITE-003') {
        // Keep the chosen status and the note, and show the ticket as the other person left it,
        // so saving again is a choice made on what is there now.
        const conflict = result.failure.conflict;
        const server = conflict ? conflictTicket(conflict.server) : null;
        // Without the ticket the list is read again, but it may not be on this page.
        setProblem(
          t(server ? 'support.conflict' : 'support.conflictReopen', {
            name: conflict?.changedBy.displayName ?? t('support.someoneElse'),
            when: conflict ? clock.formatDateTime(conflict.changedAt) : none,
          }),
        );
        onConflict(server);
        return;
      }
      const placed = placeFailure(result.failure, STATUS_FIELDS);
      setErrors(placed.errors);
      setProblem(placed.summary);
    } catch {
      setProblem(t('support.error.save'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <dl>
        <dt>{t('support.column.number')}</dt>
        <dd>{ticket.number}</dd>
        <dt>{t('support.column.employee')}</dt>
        <dd>{t('support.employee', { code: ticket.employee.code, name: ticket.employee.name })}</dd>
        <dt>{t('support.field.module')}</dt>
        <dd>{moduleLabel(ticket.module)}</dd>
        <dt>{t('support.field.category')}</dt>
        <dd>{t(CATEGORY_KEY[ticket.category])}</dd>
        <dt>{t('support.field.priority')}</dt>
        <dd>{t(PRIORITY[ticket.priority].key)}</dd>
        <dt>{t('support.column.status')}</dt>
        <dd>{t(STATUS[ticket.status].key)}</dd>
        <dt>{t('support.field.description')}</dt>
        <dd>{ticket.description}</dd>
        <dt>{t('support.context.screen')}</dt>
        <dd>{ticket.context.screen ?? none}</dd>
        <dt>{t('support.context.record')}</dt>
        <dd>{ticket.context.recordRef ?? none}</dd>
        <dt>{t('support.context.request')}</dt>
        <dd>{ticket.context.requestId ?? none}</dd>
      </dl>
      <h3>{t('support.field.attachments')}</h3>
      {ticket.attachments.length === 0 ? (
        <p>{t('support.noAttachments')}</p>
      ) : (
        <ul aria-label={t('support.field.attachments')}>
          {ticket.attachments.map((item) => (
            <li key={item.id}>
              {t('support.attachment', { name: item.name, size: sizeLabel(item.size) })}
            </li>
          ))}
        </ul>
      )}
      <h3>{t('support.history')}</h3>
      <ol aria-label={t('support.history')}>
        {ticket.history.map((entry, index) => (
          <li key={`${entry.at}-${String(index)}`}>
            {t('support.historyEntry', {
              when: clock.formatDateTime(entry.at),
              status: t(statusKey(entry.status)),
              by: entry.by,
            })}
            {entry.note ? <p>{entry.note}</p> : null}
          </li>
        ))}
      </ol>
      {canChangeStatus ? (
        <form
          noValidate
          aria-label={t('support.changeStatus')}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <h3>{t('support.changeStatus')}</h3>
          {problem ? <p role="alert">{problem}</p> : null}
          <LookupSelect
            name="status"
            labelKey="support.newStatus"
            required
            value={status}
            options={TICKET_STATUSES.map((item) => ({ value: item, label: t(STATUS[item].key) }))}
            error={errors.status}
            onChange={(value) => {
              setStatus(TICKET_STATUSES.find((item) => item === value) ?? status);
              setErrors(({ status: _cleared, ...rest }) => rest);
            }}
          />
          <TextField
            name="note"
            labelKey="support.field.note"
            optional
            multiline
            value={note}
            error={errors.note}
            onChange={setNote}
          />
          <Button primary disabled={saving} onClick={() => void save()}>
            {t('support.saveStatus')}
          </Button>
        </form>
      ) : null}
    </>
  );
}
