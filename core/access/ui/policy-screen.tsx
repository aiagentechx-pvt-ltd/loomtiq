import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ErrorState,
  LoadingState,
  Tabs,
  UnsavedChangesGuard,
  type ActionGrant,
} from '@loomtiq/ui/form';
import type { ApplicationId } from '@loomtiq/contracts';
import { PageHeader, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { presentFailure } from './failure';
import { fieldProblem, nestValues, rowName, type Draft } from './policy-draft';
import { groupsAt } from './policy-groups';
import { PolicyCard } from './policy-card';
import { PolicyPreview, passwordRuleLines } from './policy-preview';
import { PolicyRow } from './policy-row';
import { PolicySaveBar } from './policy-save-bar';
import type { PolicyApi, PolicyApplication, PolicySource, PolicyView } from './policy-api';

/** Application names come from the API in English, so they are translated by id. */
const APPLICATION_KEY: Readonly<Record<string, MessageKey>> = {
  web: 'access.policy.application.web',
  mobile: 'access.policy.application.mobile',
};

const CUSTOMER = 'customer';

/** The customer, or one application. */
type Level = ApplicationId | typeof CUSTOMER;

export interface PolicyScreenProps {
  api: PolicyApi;
  grants: readonly ActionGrant[];
  /** False when the page frame already shows the title. */
  showHeader?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  /** The page is asking to leave while there are unsaved changes. */
  leaving?: boolean;
  onLeavingStay?: () => void;
  onLeavingLeave?: () => void;
}

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; code: string | null }
  | { kind: 'ready'; view: PolicyView };

/** The sign-in and session policy, per customer and per application, with where each value comes from. */
export function PolicyScreen({
  api,
  grants,
  showHeader = true,
  onDirtyChange,
  leaving = false,
  onLeavingStay,
  onLeavingLeave,
}: PolicyScreenProps) {
  const t = useMessages();
  const canEdit = useMemo(
    () =>
      grants.some(
        (grant) =>
          grant.module === 'access' && grant.menu === 'policy' && grant.actions.includes('edit'),
      ),
    [grants],
  );
  const [level, setLevel] = useState<Level>(CUSTOMER);
  const [applications, setApplications] = useState<PolicyApplication[]>([]);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [draft, setDraft] = useState<Draft>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingLevel, setPendingLevel] = useState<Level | null>(null);
  const [focusToken, setFocusToken] = useState(0);
  const summaryRef = useRef<HTMLParagraphElement>(null);
  const request = useRef(0);
  const application = level === CUSTOMER ? null : level;
  const groups = groupsAt(application);
  const readOnly = !canEdit;
  const dirty = Object.keys(draft).length > 0;
  const onDirtyRef = useRef(onDirtyChange);
  onDirtyRef.current = onDirtyChange;

  useEffect(() => {
    onDirtyRef.current?.(dirty);
  }, [dirty]);

  const read = useCallback(async () => {
    request.current += 1;
    const mine = request.current;
    setLoad({ kind: 'loading' });
    try {
      const result = await api.readPolicy(application);
      // A slow answer for another level is dropped.
      if (mine !== request.current) {
        return;
      }
      setLoad(
        result.ok
          ? { kind: 'ready', view: result.data }
          : { kind: 'failed', code: result.failure.code },
      );
    } catch {
      if (mine === request.current) {
        setLoad({ kind: 'failed', code: null });
      }
    }
  }, [api, application]);

  useEffect(() => {
    void read();
  }, [read]);

  useEffect(() => {
    let cancelled = false;
    api
      .listApplications()
      .then((result) => {
        if (!cancelled && result.ok) {
          setApplications(result.data);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(() => {
    if (focusToken > 0) {
      summaryRef.current?.focus();
    }
  }, [focusToken]);

  function reset() {
    setDraft({});
    setErrors({});
    setSummary(null);
  }

  function switchLevel(key: string) {
    const next = key === CUSTOMER ? CUSTOMER : applications.find((item) => item.id === key)?.id;
    if (!next || next === level) {
      return;
    }
    if (dirty) {
      setPendingLevel(next);
      return;
    }
    reset();
    setMessage(null);
    setLevel(next);
  }

  function change(name: string, value: number | boolean | null) {
    const loaded = load.kind === 'ready' ? load.view.values[name]?.value : undefined;
    setDraft((current) => {
      const others = Object.fromEntries(Object.entries(current).filter(([key]) => key !== name));
      // Setting a value back to what was loaded is no change, and must not pin an override.
      return value !== null && value === loaded ? others : { ...others, [name]: value };
    });
    setErrors((current) => {
      const { [name]: _removed, ...rest } = current;
      return rest;
    });
    setMessage(null);
  }

  function refuse(text: string) {
    setSummary(text);
    setFocusToken((value) => value + 1);
  }

  async function save(): Promise<boolean> {
    if (load.kind !== 'ready' || readOnly || !dirty || saving) {
      return false;
    }
    const found: Record<string, string> = {};
    for (const group of groupsAt(application)) {
      for (const field of group.fields) {
        if (field.name in draft && fieldProblem(field, draft[field.name] ?? null)) {
          found[field.name] = field.range
            ? t('access.policy.error.range', { min: field.range.min, max: field.range.max })
            : t('access.policy.error.whole');
        }
      }
    }
    setErrors(found);
    if (Object.keys(found).length > 0) {
      refuse(t('access.policy.error.summary'));
      return false;
    }
    setSaving(true);
    try {
      const result = await api.savePolicy({
        application,
        values: nestValues(draft),
        version: load.view.version,
      });
      if (result.ok) {
        reset();
        setLoad({ kind: 'ready', view: result.data });
        setMessage(t('access.policy.saved'));
        return true;
      }
      const { failure } = result;
      if (failure.code === 'WRITE-003') {
        // Reload the other person's values and keep this person's changes on top of them.
        refuse(
          t('access.policy.conflict', {
            name: failure.conflict?.changedBy.displayName ?? t('access.policy.someoneElse'),
          }),
        );
        await read();
        return false;
      }
      const shownNames = groups.flatMap((group) => group.fields.map((field) => field.name));
      const presented = presentFailure(
        {
          ...failure,
          fields: failure.fields?.map((field) => ({ ...field, field: rowName(field.field) })),
        },
        shownNames,
      );
      setErrors(
        Object.fromEntries((presented.fields ?? []).map((field) => [field.field, field.message])),
      );
      const unplaced = (failure.fields ?? []).some(
        (field) => !shownNames.includes(rowName(field.field)),
      );
      // The generic summary is enough only when every message is shown on its row.
      refuse(
        presented.fields?.length && !unplaced
          ? t('access.policy.error.summary')
          : presented.message,
      );
      return false;
    } catch {
      refuse(t('access.policy.error.save'));
      return false;
    } finally {
      setSaving(false);
    }
  }

  const levels = [
    { key: CUSTOMER, label: t('access.policy.level.customer') },
    ...applications.map((item) => ({
      key: item.id as string,
      label: APPLICATION_KEY[item.id] ? t(APPLICATION_KEY[item.id] as MessageKey) : item.name,
    })),
  ];

  let body;
  if (load.kind === 'loading') {
    body = <LoadingState />;
  } else if (load.kind === 'failed') {
    body = (
      <ErrorState
        titleKey={load.code ? 'access.policy.loadFailedCode' : 'access.policy.loadFailed'}
        titleVars={load.code ? { code: load.code } : undefined}
        onRetry={() => void read()}
      />
    );
  } else {
    const { view } = load;
    const showsPassword = groups.some((group) =>
      group.fields.some((field) => field.name === 'password.minLength'),
    );
    const ownSource: PolicySource = application ? 'application' : 'customer';
    const current = (name: string): number | boolean | undefined => {
      const pending = draft[name];
      return name in draft && pending !== null ? pending : view.values[name]?.value;
    };
    body =
      groups.length === 0 ? (
        <p className="lq-section-note">{t('access.policy.nothingHere')}</p>
      ) : (
        <form
          noValidate
          aria-label={t('access.policy.title')}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="lq-policy-columns">
            <div className="lq-policy-groups">
              {groups.map((group) => (
                <PolicyCard
                  key={group.headingKey}
                  headingKey={group.headingKey}
                  customerLevel={application === null}
                >
                  {group.fields.map((field) => (
                    <PolicyRow
                      key={field.name}
                      field={field}
                      entry={view.values[field.name]}
                      shown={current(field.name)}
                      changed={field.name in draft}
                      removing={draft[field.name] === null}
                      readOnly={readOnly}
                      error={errors[field.name]}
                      ownSource={ownSource}
                      onChange={(value) => {
                        change(field.name, value);
                      }}
                    />
                  ))}
                </PolicyCard>
              ))}
            </div>
            {showsPassword ? <PolicyPreview lines={passwordRuleLines(current, t)} /> : null}
          </div>
        </form>
      );
  }

  return (
    <>
      {showHeader ? (
        <PageHeader titleKey="access.policy.title" scopeNote={t('access.policy.subtitle')} />
      ) : null}
      {message ? (
        <p role="status" className="lq-section-note">
          {message}
        </p>
      ) : null}
      {summary ? (
        <p role="alert" tabIndex={-1} ref={summaryRef} className="lq-error-note">
          {summary}
        </p>
      ) : null}
      <div className="lq-tab-bar">
        <Tabs
          aria-label={t('access.policy.levels')}
          items={levels}
          active={level}
          onChange={switchLevel}
        />
      </div>
      {body}
      {readOnly || groups.length === 0 ? null : (
        <PolicySaveBar
          changeCount={Object.keys(draft).length}
          saving={saving}
          onSave={() => void save()}
          onDiscard={reset}
        />
      )}
      <UnsavedChangesGuard
        open={pendingLevel !== null && !saving}
        record={levels.find((item) => item.key === level)?.label ?? ''}
        onStay={() => {
          setPendingLevel(null);
        }}
        onDiscard={() => {
          const next = pendingLevel;
          setPendingLevel(null);
          reset();
          if (next) {
            setLevel(next);
          }
        }}
        onSave={() => {
          const next = pendingLevel;
          void save().then((saved) => {
            setPendingLevel(null);
            if (saved && next) {
              setLevel(next);
            }
          });
        }}
      />
      <UnsavedChangesGuard
        open={leaving && !saving}
        record={levels.find((item) => item.key === level)?.label ?? ''}
        onStay={() => onLeavingStay?.()}
        onDiscard={() => {
          reset();
          onLeavingLeave?.();
        }}
        onSave={() => {
          void save().then((saved) => {
            if (saved) {
              onLeavingLeave?.();
            } else {
              onLeavingStay?.();
            }
          });
        }}
      />
    </>
  );
}
