import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  branchCalendarDateToUtc,
  branchPlainDate,
  Button,
  EmptyState,
  EntityDrawer,
  ErrorState,
  LoadingState,
  LookupSelect,
  PlainDateField,
  Tabs,
  TextField,
  UnsavedChangesGuard,
  type ActionGrant,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { accessScreenActions } from './actions';
import { presentFailure } from './failure';
import type { Notice, NoticeApi, NoticeApplication, NoticeInput, NoticeState } from './notice-api';

/** Plain text, at most 500 characters. */
export const NOTICE_TEXT_LIMIT = 500;

const STATES: readonly { key: NoticeState; labelKey: MessageKey }[] = [
  { key: 'current', labelKey: 'access.notices.state.current' },
  { key: 'scheduled', labelKey: 'access.notices.state.scheduled' },
  { key: 'past', labelKey: 'access.notices.state.past' },
  { key: 'all', labelKey: 'access.notices.state.all' },
];

const ALL_APPLICATIONS = 'all';

type FieldName = 'text' | 'from' | 'to' | 'application';

/** Request fields as the drawer names them. */
const REQUEST_FIELD: Readonly<Record<string, FieldName>> = {
  text: 'text',
  validFrom: 'from',
  validTo: 'to',
  application: 'application',
};

export interface NoticeScreenProps {
  api: NoticeApi;
  grants: readonly ActionGrant[];
}

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; code: string | null }
  | { kind: 'ready'; notices: Notice[] };

/**
 * Notices run for whole branch days. `from` and `to` are plain dates, and `to` is the last day
 * shown (inclusive); an empty `to` means no end.
 */
interface Draft {
  id: string | null;
  version: number;
  text: string;
  from: string;
  to: string;
  application: string | null;
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function startOfDay(date: string, timeZone: string): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return branchCalendarDateToUtc(year, month, day, timeZone);
}

/** `validTo` is the start of the day after the last one, so the last day is the one before it. */
function lastDay(validTo: string, timeZone: string): string {
  return branchPlainDate(new Date(Date.parse(validTo) - 1), timeZone);
}

function emptyDraft(timeZone: string): Draft {
  return {
    id: null,
    version: 0,
    text: '',
    from: branchPlainDate(new Date(), timeZone),
    to: '',
    application: null,
  };
}

function draftOf(notice: Notice, timeZone: string): Draft {
  return {
    id: notice.id,
    version: notice.version,
    text: notice.text,
    from: branchPlainDate(notice.validFrom, timeZone),
    to: notice.validTo ? lastDay(notice.validTo, timeZone) : '',
    application: notice.application,
  };
}

function inputOf(draft: Draft, timeZone: string): NoticeInput {
  return {
    text: draft.text.trim(),
    validFrom: startOfDay(draft.from, timeZone),
    validTo: draft.to ? startOfDay(addDays(draft.to, 1), timeZone) : null,
    application: draft.application,
  };
}

function sameDraft(a: Draft, b: Draft): boolean {
  return a.text === b.text && a.from === b.from && a.to === b.to && a.application === b.application;
}

function draftProblems(draft: Draft): Partial<Record<FieldName, MessageKey>> {
  const problems: Partial<Record<FieldName, MessageKey>> = {};
  const text = draft.text.trim();
  if (text.length === 0) {
    problems.text = 'access.notices.error.textRequired';
  } else if (text.length > NOTICE_TEXT_LIMIT) {
    problems.text = 'access.notices.error.textTooLong';
  }
  if (!draft.from) {
    problems.from = 'access.notices.error.fromRequired';
  } else if (draft.to && draft.to < draft.from) {
    problems.to = 'access.notices.error.toBeforeFrom';
  }
  return problems;
}

/** Lists, creates and edits the notices shown on the sign-in page. */
export function NoticeScreen({ api, grants }: NoticeScreenProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const { timeZone } = clock;
  const actions = useMemo(() => accessScreenActions(grants, 'notices'), [grants]);
  const [state, setState] = useState<NoticeState>('current');
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [applications, setApplications] = useState<NoticeApplication[]>([]);
  const [applicationsFailed, setApplicationsFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [baseline, setBaseline] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [conflictNote, setConflictNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const request = useRef(0);

  const read = useCallback(async () => {
    request.current += 1;
    const mine = request.current;
    setLoad({ kind: 'loading' });
    try {
      const result = await api.listNotices(state);
      if (mine !== request.current) {
        return;
      }
      setLoad(
        result.ok
          ? { kind: 'ready', notices: result.data }
          : { kind: 'failed', code: result.failure.code },
      );
    } catch {
      if (mine === request.current) {
        setLoad({ kind: 'failed', code: null });
      }
    }
  }, [api, state]);

  useEffect(() => {
    void read();
  }, [read]);

  useEffect(() => {
    let cancelled = false;
    api
      .listApplications()
      .then((result) => {
        if (cancelled) {
          return;
        }
        if (result.ok) {
          setApplications(result.data);
        } else {
          setApplicationsFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setApplicationsFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  const applicationName = useCallback(
    (id: string | null) =>
      id === null
        ? t('access.notices.application.all')
        : (applications.find((item) => item.id === id)?.name ??
          t('access.notices.application.other')),
    [applications, t],
  );

  const options = useMemo(() => {
    const known = applications.map((item) => ({ value: item.id as string, label: item.name }));
    const current = draft?.application;
    const missing =
      current && !applications.some((item) => item.id === current)
        ? [{ value: current, label: t('access.notices.application.other') }]
        : [];
    return [
      { value: ALL_APPLICATIONS, label: t('access.notices.application.all') },
      ...known,
      ...missing,
    ];
  }, [applications, draft?.application, t]);

  const readOnly = draft?.id ? !actions.update : !actions.create;
  const dirty = draft !== null && baseline !== null && !sameDraft(draft, baseline);

  function open(next: Draft) {
    setDraft(next);
    setBaseline(next);
    setErrors({});
    setSummary(null);
    setConflictNote(null);
    setMessage(null);
  }

  function close() {
    setDraft(null);
    setBaseline(null);
    setErrors({});
    setSummary(null);
    setConflictNote(null);
    setClosing(false);
  }

  function requestClose() {
    if (dirty && !readOnly) {
      setClosing(true);
    } else {
      close();
    }
  }

  async function save(): Promise<boolean> {
    if (!draft || readOnly || saving) {
      return false;
    }
    const found = draftProblems(draft);
    const shown: Partial<Record<FieldName, string>> = {};
    for (const [field, key] of Object.entries(found) as [FieldName, MessageKey][]) {
      shown[field] = t(key, { limit: NOTICE_TEXT_LIMIT });
    }
    setErrors(shown);
    setSummary(null);
    if (Object.keys(shown).length > 0) {
      return false;
    }
    const body = inputOf(draft, timeZone);
    setSaving(true);
    try {
      const result = draft.id
        ? await api.updateNotice(draft.id, { ...body, version: draft.version })
        : await api.createNotice(body);
      if (result.ok) {
        close();
        setMessage(t(draft.id ? 'access.notices.saved.edit' : 'access.notices.saved.create'));
        await read();
        return true;
      }
      const { failure } = result;
      if (failure.code === 'WRITE-003') {
        // Keep what the person typed; saving again replaces the other change.
        const conflict = failure.conflict;
        setDraft((current) =>
          current && conflict ? { ...current, version: conflict.version } : current,
        );
        setConflictNote(
          t('access.notices.conflict', {
            name: conflict?.changedBy.displayName ?? t('access.notices.someoneElse'),
          }),
        );
        void read();
        return false;
      }
      const presented = presentFailure(failure, Object.keys(REQUEST_FIELD));
      const fieldErrors: Partial<Record<FieldName, string>> = {};
      for (const field of presented.fields ?? []) {
        const name = REQUEST_FIELD[field.field];
        if (name) {
          fieldErrors[name] = field.message;
        }
      }
      const unplaced = (failure.fields ?? []).some((field) => !REQUEST_FIELD[field.field]);
      setErrors(fieldErrors);
      // A message is needed only for what no field shows.
      setSummary(Object.keys(fieldErrors).length > 0 && !unplaced ? null : presented.message);
      return false;
    } catch {
      setSummary(t('access.notices.error.save'));
      return false;
    } finally {
      setSaving(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void save();
  }

  function patch(change: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...change } : current));
  }

  const list =
    load.kind === 'loading' ? (
      <LoadingState />
    ) : load.kind === 'failed' ? (
      <ErrorState
        titleKey={load.code ? 'access.notices.loadFailedCode' : 'access.notices.loadFailed'}
        titleVars={load.code ? { code: load.code } : undefined}
        onRetry={() => void read()}
      />
    ) : load.notices.length === 0 ? (
      <EmptyState kind="nothing-yet" titleKey="access.notices.empty" />
    ) : (
      <table>
        <thead>
          <tr>
            <th scope="col">{t('access.notices.column.text')}</th>
            <th scope="col">{t('access.notices.column.application')}</th>
            <th scope="col">{t('access.notices.column.from')}</th>
            <th scope="col">{t('access.notices.column.to')}</th>
            <th scope="col">{t('access.notices.column.actions')}</th>
          </tr>
        </thead>
        <tbody>
          {load.notices.map((notice) => (
            <tr key={notice.id}>
              <th scope="row">{notice.text}</th>
              <td>{applicationName(notice.application)}</td>
              <td>{clock.formatDate(notice.validFrom)}</td>
              <td>
                {notice.validTo
                  ? clock.formatDate(new Date(Date.parse(notice.validTo) - 1))
                  : t('access.notices.noEnd')}
              </td>
              <td>
                {actions.view ? (
                  <Button
                    onClick={() => {
                      open(draftOf(notice, timeZone));
                    }}
                  >
                    {t(actions.update ? 'access.notices.edit' : 'access.notices.view')}
                  </Button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );

  return (
    <>
      {message ? <p role="status">{message}</p> : null}
      {applicationsFailed ? <p role="alert">{t('access.notices.applicationsFailed')}</p> : null}
      {actions.create ? (
        <Button
          primary
          onClick={() => {
            open(emptyDraft(timeZone));
          }}
        >
          {t('access.notices.new')}
        </Button>
      ) : null}
      <Tabs
        aria-label={t('access.notices.states')}
        items={STATES.map((item) => ({ key: item.key, label: t(item.labelKey) }))}
        active={state}
        onChange={(key) => {
          setState(STATES.find((item) => item.key === key)?.key ?? 'current');
        }}
      />
      {list}
      <EntityDrawer
        open={draft !== null}
        mode={draft?.id ? 'edit' : 'create'}
        width={640}
        formId="notice-form"
        readOnly={readOnly}
        titleKey={
          !draft?.id
            ? 'access.notices.drawer.create'
            : readOnly
              ? 'access.notices.drawer.view'
              : 'access.notices.drawer.edit'
        }
        onClose={requestClose}
      >
        {draft ? (
          <form id="notice-form" noValidate onSubmit={submit}>
            {conflictNote ? <p role="alert">{conflictNote}</p> : null}
            {summary ? <p role="alert">{summary}</p> : null}
            <TextField
              name="text"
              labelKey="access.notices.field.text"
              required
              multiline
              readOnly={readOnly}
              value={draft.text}
              error={errors.text}
              hint={t('access.notices.field.textCount', {
                count: draft.text.trim().length,
                limit: NOTICE_TEXT_LIMIT,
              })}
              onChange={(text) => {
                patch({ text });
              }}
            />
            <PlainDateField
              name="validFrom"
              labelKey="access.notices.field.validFrom"
              required
              disabled={readOnly}
              value={draft.from}
              error={errors.from}
              onChange={(from) => {
                patch({ from: from ?? '' });
              }}
            />
            <PlainDateField
              name="validTo"
              labelKey="access.notices.field.validTo"
              optional
              disabled={readOnly}
              value={draft.to}
              error={errors.to}
              onChange={(to) => {
                patch({ to: to ?? '' });
              }}
            />
            <LookupSelect
              name="application"
              labelKey="access.notices.field.application"
              disabled={readOnly}
              value={draft.application ?? ALL_APPLICATIONS}
              options={options}
              error={errors.application}
              onChange={(next) => {
                patch({ application: next === ALL_APPLICATIONS ? null : next });
              }}
            />
          </form>
        ) : null}
      </EntityDrawer>
      <UnsavedChangesGuard
        open={closing && !saving}
        record={draft?.text.trim().slice(0, 40) || t('access.notices.new')}
        onStay={() => {
          setClosing(false);
        }}
        onDiscard={close}
        onSave={() => {
          void save().then((saved) => {
            if (!saved) {
              setClosing(false);
            }
          });
        }}
      />
    </>
  );
}
