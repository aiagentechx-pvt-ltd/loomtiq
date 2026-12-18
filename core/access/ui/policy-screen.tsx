import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Button,
  Checkbox,
  ErrorState,
  LoadingState,
  NumberField,
  StatusChip,
  Tabs,
  UnsavedChangesGuard,
  type ActionGrant,
  type ChipTone,
} from '@loomtiq/ui/form';
import { policyRanges, type ApplicationId } from '@loomtiq/contracts';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { presentFailure } from './failure';
import type {
  PolicyApi,
  PolicyApplication,
  PolicyPatchValues,
  PolicySource,
  PolicyView,
} from './policy-api';

interface PolicyField {
  name: string;
  labelKey: MessageKey;
  kind: 'number' | 'boolean';
  /** Inclusive whole-number range, shared with the policy API. */
  range?: { readonly min: number; readonly max: number };
  /** Shown after a number, as the "Security settings" design does. */
  unitKey?: MessageKey;
}

interface PolicyGroup {
  headingKey: MessageKey;
  fields: readonly PolicyField[];
}

/** Every value in `PolicyValues`, in the order of the "Security settings" design. */
const POLICY_GROUPS: readonly PolicyGroup[] = [
  {
    headingKey: 'access.policy.group.password',
    fields: [
      {
        name: 'password.minLength',
        labelKey: 'access.policy.field.password.minLength',
        kind: 'number',
        range: policyRanges['password.minLength'],
        unitKey: 'access.policy.unit.characters',
      },
      { name: 'password.upper', labelKey: 'access.policy.field.password.upper', kind: 'boolean' },
      { name: 'password.lower', labelKey: 'access.policy.field.password.lower', kind: 'boolean' },
      { name: 'password.digit', labelKey: 'access.policy.field.password.digit', kind: 'boolean' },
      {
        name: 'password.special',
        labelKey: 'access.policy.field.password.special',
        kind: 'boolean',
      },
      {
        name: 'password.historyCount',
        labelKey: 'access.policy.field.password.historyCount',
        kind: 'number',
        range: policyRanges['password.historyCount'],
        unitKey: 'access.policy.unit.passwords',
      },
      {
        name: 'password.temporaryHours',
        labelKey: 'access.policy.field.password.temporaryHours',
        kind: 'number',
        range: policyRanges['password.temporaryHours'],
        unitKey: 'access.policy.unit.hours',
      },
    ],
  },
  {
    headingKey: 'access.policy.group.session',
    fields: [
      {
        name: 'idleMinutes',
        labelKey: 'access.policy.field.idleMinutes',
        kind: 'number',
        range: policyRanges.idleMinutes,
        unitKey: 'access.policy.unit.minutes',
      },
      {
        name: 'absoluteHours',
        labelKey: 'access.policy.field.absoluteHours',
        kind: 'number',
        range: policyRanges.absoluteHours,
        unitKey: 'access.policy.unit.hours',
      },
      {
        name: 'warnSeconds',
        labelKey: 'access.policy.field.warnSeconds',
        kind: 'number',
        range: policyRanges.warnSeconds,
        unitKey: 'access.policy.unit.seconds',
      },
      {
        name: 'singleSessionPerChannel',
        labelKey: 'access.policy.field.singleSessionPerChannel',
        kind: 'boolean',
      },
      {
        name: 'keepSignedInAllowed',
        labelKey: 'access.policy.field.keepSignedInAllowed',
        kind: 'boolean',
      },
      {
        name: 'rememberEmployeeAllowed',
        labelKey: 'access.policy.field.rememberEmployeeAllowed',
        kind: 'boolean',
      },
    ],
  },
  {
    headingKey: 'access.policy.group.throttle',
    fields: [
      {
        name: 'throttle.attempts',
        labelKey: 'access.policy.field.throttle.attempts',
        kind: 'number',
        range: policyRanges['throttle.attempts'],
        unitKey: 'access.policy.unit.wrongPasswords',
      },
      {
        name: 'throttle.windowMinutes',
        labelKey: 'access.policy.field.throttle.windowMinutes',
        kind: 'number',
        range: policyRanges['throttle.windowMinutes'],
        unitKey: 'access.policy.unit.minutes',
      },
    ],
  },
  {
    headingKey: 'access.policy.group.mfa',
    fields: [
      {
        name: 'mfa.requiredForPrivileged',
        labelKey: 'access.policy.field.mfa.requiredForPrivileged',
        kind: 'boolean',
      },
    ],
  },
  {
    headingKey: 'access.policy.group.floor',
    fields: [
      {
        name: 'pin.length',
        labelKey: 'access.policy.field.pin.length',
        kind: 'number',
        range: policyRanges['pin.length'],
        unitKey: 'access.policy.unit.digits',
      },
      {
        name: 'floor.recentShown',
        labelKey: 'access.policy.field.floor.recentShown',
        kind: 'boolean',
      },
      {
        name: 'floor.recentCount',
        labelKey: 'access.policy.field.floor.recentCount',
        kind: 'number',
        range: policyRanges['floor.recentCount'],
        unitKey: 'access.policy.unit.people',
      },
      {
        name: 'floor.codePinAllowed',
        labelKey: 'access.policy.field.floor.codePinAllowed',
        kind: 'boolean',
      },
      {
        name: 'badge.lifetimeDays',
        labelKey: 'access.policy.field.badge.lifetimeDays',
        kind: 'number',
        range: policyRanges['badge.lifetimeDays'],
        unitKey: 'access.policy.unit.days',
      },
    ],
  },
];

const FIELD_NAMES = POLICY_GROUPS.flatMap((group) => group.fields.map((field) => field.name));

const SOURCE: Record<PolicySource, { key: MessageKey; tone: ChipTone }> = {
  application: { key: 'access.policy.source.application', tone: 'info' },
  customer: { key: 'access.policy.source.customer', tone: 'success' },
  default: { key: 'access.policy.source.default', tone: 'neutral' },
};

/** Application names come from the API in English, so they are translated by id. */
const APPLICATION_KEY: Readonly<Record<string, MessageKey>> = {
  web: 'access.policy.application.web',
  mobile: 'access.policy.application.mobile',
};

const CUSTOMER = 'customer';

/** The customer, or one application. */
type Level = ApplicationId | typeof CUSTOMER;

const HEADER: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 8,
};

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

/** A changed value, or null to remove this level's override so the level above applies. */
type Draft = Record<string, number | boolean | null>;

function fieldProblem(field: PolicyField, value: number | boolean | null): boolean {
  if (field.kind !== 'number' || typeof value !== 'number') {
    return false;
  }
  // An emptied number field is NaN, which is not a whole number either.
  if (!Number.isInteger(value)) {
    return true;
  }
  const { min, max } = field.range ?? { min: 0, max: Number.MAX_SAFE_INTEGER };
  return value < min || value > max;
}

/** `{ 'password.minLength': 10 }` becomes `{ password: { minLength: 10 } }`, as `PolicyValues` is nested. */
function nestValues(draft: Draft): PolicyPatchValues {
  const nested: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(draft)) {
    const [head, tail] = name.split('.', 2) as [string, string | undefined];
    if (tail === undefined) {
      nested[head] = value;
    } else {
      const group = (nested[head] ?? {}) as Record<string, unknown>;
      group[tail] = value;
      nested[head] = group;
    }
  }
  return nested as PolicyPatchValues;
}

/** The API names a refused value by its request path, such as `values.password.minLength`. */
function rowName(field: string): string {
  return field.startsWith('values.') ? field.slice('values.'.length) : field;
}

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
    for (const group of POLICY_GROUPS) {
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
      const presented = presentFailure(
        {
          ...failure,
          fields: failure.fields?.map((field) => ({ ...field, field: rowName(field.field) })),
        },
        FIELD_NAMES,
      );
      setErrors(
        Object.fromEntries((presented.fields ?? []).map((field) => [field.field, field.message])),
      );
      const unplaced = (failure.fields ?? []).some(
        (field) => !FIELD_NAMES.includes(rowName(field.field)),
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
    const ownSource: PolicySource = application ? 'application' : 'customer';
    const current = (name: string): number | boolean | undefined => {
      const pending = draft[name];
      return name in draft && pending !== null ? pending : view.values[name]?.value;
    };
    const minLength = current('password.minLength');
    const history = current('password.historyCount');
    const preview: string[] = [
      ...(typeof minLength === 'number' && Number.isInteger(minLength)
        ? [t('access.policy.preview.minLength', { count: minLength })]
        : []),
      ...(current('password.upper') === true ? [t('access.policy.field.password.upper')] : []),
      ...(current('password.lower') === true ? [t('access.policy.field.password.lower')] : []),
      ...(current('password.digit') === true ? [t('access.policy.field.password.digit')] : []),
      ...(current('password.special') === true ? [t('access.policy.field.password.special')] : []),
      ...(typeof history === 'number' && history > 0
        ? [t('access.policy.preview.history', { count: history })]
        : []),
    ];
    body = (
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
            {POLICY_GROUPS.map((group) => (
              <fieldset key={group.headingKey} className="lq-policy-card">
                <legend>{t(group.headingKey)}</legend>
                {group.fields.map((field) => {
                  const entry = view.values[field.name];
                  const label = t(field.labelKey);
                  const changed = field.name in draft;
                  const removing = changed && draft[field.name] === null;
                  const shown = current(field.name);
                  const source = entry ? SOURCE[entry.source] : null;
                  const canInherit = !readOnly && entry?.source === ownSource && !removing;
                  return (
                    <div
                      key={field.name}
                      role="group"
                      aria-label={label}
                      data-field={field.name}
                      className={changed ? 'lq-policy-row lq-changed' : 'lq-policy-row'}
                    >
                      {!entry ? (
                        <p className="lq-section-note">
                          {label}: {t('access.policy.unavailable')}
                        </p>
                      ) : field.kind === 'number' ? (
                        <div className="lq-policy-number">
                          <NumberField
                            name={field.name}
                            id={field.name}
                            labelKey={field.labelKey}
                            value={typeof shown === 'number' && !Number.isNaN(shown) ? shown : null}
                            readOnly={readOnly || removing}
                            error={errors[field.name]}
                            onChange={(value) => {
                              change(field.name, value ?? Number.NaN);
                            }}
                          />
                          {field.unitKey ? (
                            <span className="lq-policy-unit">{t(field.unitKey)}</span>
                          ) : null}
                        </div>
                      ) : (
                        <Checkbox
                          checked={shown === true}
                          disabled={readOnly || removing}
                          onChange={(checked) => {
                            change(field.name, checked);
                          }}
                        >
                          {label}
                        </Checkbox>
                      )}
                      {field.kind === 'boolean' && errors[field.name] ? (
                        <p role="alert">{errors[field.name]}</p>
                      ) : null}
                      <div className="lq-policy-source">
                        {removing ? (
                          <span className="lq-changed-label">
                            {t('access.policy.inheritOnSave')}
                          </span>
                        ) : changed ? (
                          <span className="lq-changed-label">{t('conflict.changed')}</span>
                        ) : source ? (
                          <StatusChip tone={source.tone}>{t(source.key)}</StatusChip>
                        ) : null}
                        {canInherit ? (
                          <Button
                            kind="link"
                            onClick={() => {
                              change(field.name, null);
                            }}
                          >
                            {t(
                              application
                                ? 'access.policy.useCustomer'
                                : 'access.policy.useDefault',
                            )}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </fieldset>
            ))}
          </div>
          <aside aria-label={t('access.policy.preview.title')} className="lq-policy-preview">
            <h2>{t('access.policy.preview.title')}</h2>
            <h3>{t('access.policy.preview.intro')}</h3>
            {preview.length === 0 ? (
              <p className="lq-section-note">{t('access.policy.preview.none')}</p>
            ) : (
              <ul aria-label={t('access.policy.preview.intro')} className="lq-check-list">
                {preview.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      </form>
    );
  }

  return (
    <>
      <div style={HEADER}>
        {showHeader ? <h1>{t('access.policy.title')}</h1> : <span />}
        {readOnly ? null : (
          <div className="lq-actions">
            <Button disabled={!dirty || saving} onClick={reset}>
              {t('access.policy.discard')}
            </Button>
            <Button primary disabled={!dirty || saving} onClick={() => void save()}>
              {t('access.policy.save')}
            </Button>
          </div>
        )}
      </div>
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
