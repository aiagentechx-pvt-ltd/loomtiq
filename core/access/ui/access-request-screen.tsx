import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingState,
  LookupSelect,
  Select,
  StatusChip,
  TextField,
  type LookupOption,
} from '@loomtiq/ui/form';
import { translate, useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { AccessRequestItem, AssignmentInput, UserClass } from '@loomtiq/contracts';
import type { AccessRequestApi, AccessRequestFailure } from './access-request-api';
import {
  checkBody,
  EMPTY_CHECK,
  IdentityCheckFields,
  TemporaryPasswordPanel,
  type IdentityCheckDraft,
  type IssuedView,
} from './user-screen';

export interface AccessRequestScreenProps {
  api: AccessRequestApi;
  /** The choices the host loads from roles and the organisation. */
  roles: LookupOption[];
  branches: LookupOption[];
  companies: LookupOption[];
  units: LookupOption[];
}

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; code: string | null }
  | { kind: 'ready'; requests: AccessRequestItem[] };

type BranchLevel = 'branch' | 'company';

const CLASS_KEYS: Record<UserClass, MessageKey> = {
  CO: 'access.fulfil.class.CO',
  RO: 'access.fulfil.class.RO',
  BR: 'access.fulfil.class.BR',
};

const RESOURCE_KEYS: Readonly<Record<string, MessageKey>> = {
  'named-user': 'access.plan.resource.named-user',
  site: 'access.plan.resource.site',
};

interface Draft {
  userClass: UserClass | '';
  roleId: string;
  level: BranchLevel;
  target: string;
  defaultBranchId: string;
  email: string;
  check: IdentityCheckDraft;
}

const EMPTY_DRAFT: Draft = {
  userClass: '',
  roleId: '',
  level: 'branch',
  target: '',
  defaultBranchId: '',
  email: '',
  check: EMPTY_CHECK,
};

/** The one assignment the class allows. CO is corporate, RO is one unit, BR is a branch or a company. */
function assignmentOf(draft: Draft): AssignmentInput | null {
  if (draft.userClass === '' || draft.roleId === '') {
    return null;
  }
  if (draft.userClass === 'CO') {
    return { level: 'corporate', roleId: draft.roleId };
  }
  if (draft.target === '') {
    return null;
  }
  if (draft.userClass === 'RO') {
    return { level: 'unit', roleId: draft.roleId, unitId: draft.target };
  }
  return draft.level === 'branch'
    ? { level: 'branch', roleId: draft.roleId, branchId: draft.target }
    : { level: 'company', roleId: draft.roleId, companyId: draft.target };
}

function canSubmit(draft: Draft): boolean {
  return (
    assignmentOf(draft) !== null && draft.check.checkedBy.trim() !== '' && draft.check.method !== ''
  );
}

/** What a refusal says. A full plan names the limit; the other codes use the server's message. */
function refusalText(failure: AccessRequestFailure): string {
  if (failure.code === 'ENT-001' && failure.limit !== undefined && failure.inUse !== undefined) {
    const resource = RESOURCE_KEYS[failure.kind ?? ''];
    return translate('access.fulfil.planFull', {
      resource: resource ? translate(resource) : (failure.kind ?? ''),
      limit: failure.limit,
      inUse: failure.inUse,
    });
  }
  if (failure.code === 'ENT-002') {
    return translate('access.fulfil.planSuspended');
  }
  // WRITE-001 names the field that was refused (employee, assignments, defaultBranchId, request).
  const fields = failure.fields ?? [];
  return fields.length > 0 ? fields.map((field) => field.message).join(' ') : failure.message;
}

/**
 * Open Workforce access requests, and the dialog that turns one into a working login. The
 * server decides every refusal; the screen only says it.
 */
export function AccessRequestScreen({
  api,
  roles,
  branches,
  companies,
  units,
}: AccessRequestScreenProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [active, setActive] = useState<AccessRequestItem | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [issued, setIssued] = useState<IssuedView | null>(null);
  const [alreadyGiven, setAlreadyGiven] = useState<string | null>(null);

  const read = useCallback(async () => {
    setLoad({ kind: 'loading' });
    try {
      const result = await api.listOpen();
      setLoad(
        result.ok
          ? { kind: 'ready', requests: result.data }
          : { kind: 'failed', code: result.failure.code },
      );
    } catch {
      setLoad({ kind: 'failed', code: null });
    }
  }, [api]);

  useEffect(() => {
    void read();
  }, [read]);

  function open(request: AccessRequestItem) {
    setDraft(EMPTY_DRAFT);
    setRefusal(null);
    setIssued(null);
    setAlreadyGiven(null);
    setActive(request);
  }

  async function submit() {
    const assignment = assignmentOf(draft);
    const method = draft.check.method;
    if (!active || !assignment || draft.userClass === '' || method === '') {
      return;
    }
    setBusy(true);
    setRefusal(null);
    try {
      const result = await api.fulfil(active.id, {
        userClass: draft.userClass,
        assignments: [assignment],
        defaultBranchId: draft.defaultBranchId === '' ? null : draft.defaultBranchId,
        email: draft.email.trim() === '' ? null : draft.email.trim(),
        identityCheck: { ...checkBody(draft.check), method },
      });
      if (result.ok) {
        // A repeated fulfil returns the existing user and no password: it was shown once.
        setIssued(
          result.data.issued ? { name: active.employee.name, issue: result.data.issued } : null,
        );
        setAlreadyGiven(result.data.issued ? null : active.employee.name);
        setLoad((current) =>
          current.kind === 'ready'
            ? { kind: 'ready', requests: current.requests.filter((r) => r.id !== active.id) }
            : current,
        );
        setActive(null);
      } else {
        setRefusal(refusalText(result.failure));
      }
    } catch {
      setRefusal(t('access.fulfil.failed'));
    } finally {
      setBusy(false);
    }
  }

  if (load.kind === 'loading') {
    return <LoadingState />;
  }
  if (load.kind === 'failed') {
    return (
      <ErrorState
        titleKey={load.code ? 'access.fulfil.loadFailedCode' : 'access.fulfil.loadFailed'}
        titleVars={load.code ? { code: load.code } : undefined}
        onRetry={() => void read()}
      />
    );
  }

  const targets =
    draft.userClass === 'RO' ? units : draft.level === 'branch' ? branches : companies;
  const targetLabel: MessageKey =
    draft.userClass === 'RO'
      ? 'access.fulfil.unit'
      : draft.level === 'branch'
        ? 'access.assignment.branch'
        : 'access.assignment.company';

  return (
    <div>
      <h2>{t('access.fulfil.heading')}</h2>
      {issued ? <TemporaryPasswordPanel view={issued} /> : null}
      {alreadyGiven ? (
        <p role="status">{t('access.fulfil.alreadyGiven', { name: alreadyGiven })}</p>
      ) : null}
      {load.requests.length === 0 ? (
        <EmptyState kind="nothing-yet" titleKey="access.fulfil.empty" />
      ) : (
        <table aria-label={t('access.fulfil.heading')}>
          <thead>
            <tr>
              <th scope="col">{t('access.fulfil.column.code')}</th>
              <th scope="col">{t('access.fulfil.column.name')}</th>
              <th scope="col">{t('access.fulfil.column.designation')}</th>
              <th scope="col">{t('access.fulfil.column.requested')}</th>
              <th scope="col">{t('access.fulfil.column.status')}</th>
              <th scope="col">{t('access.fulfil.column.action')}</th>
            </tr>
          </thead>
          <tbody>
            {load.requests.map((request) => {
              const inactive = request.employee.status === 'inactive';
              return (
                <tr key={request.id}>
                  <th scope="row">{request.employee.code}</th>
                  <td>{request.employee.name}</td>
                  <td>{request.employee.designation}</td>
                  <td>
                    {t('access.fulfil.requestedBy', {
                      name: request.requestedBy,
                      when: clock.formatDateTime(request.requestedAt),
                    })}
                    {request.note ? <div>{request.note}</div> : null}
                  </td>
                  <td>
                    {inactive ? (
                      <StatusChip tone="warning">{t('access.fulfil.employeeInactive')}</StatusChip>
                    ) : null}
                  </td>
                  <td>
                    <Button disabled={inactive} onClick={() => open(request)}>
                      {t('access.fulfil.give', { name: request.employee.name })}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <FormDialog
        open={active !== null}
        title={t('access.fulfil.dialogTitle', { name: active?.employee.name ?? '' })}
        confirmLabel={t('access.fulfil.confirm')}
        confirmDisabled={!canSubmit(draft)}
        busy={busy}
        onConfirm={() => void submit()}
        onCancel={() => setActive(null)}
      >
        {refusal ? <p role="alert">{refusal}</p> : null}
        <label>
          {t('access.fulfil.userClass')}
          <Select
            aria-label={t('access.fulfil.userClass')}
            value={draft.userClass === '' ? undefined : draft.userClass}
            options={(['CO', 'RO', 'BR'] as const).map((value) => ({
              value,
              label: t(CLASS_KEYS[value]),
            }))}
            onChange={(value) => setDraft({ ...draft, userClass: value, target: '' })}
          />
        </label>
        <LookupSelect
          labelKey="access.assignment.role"
          name="fulfil-role"
          value={draft.roleId}
          options={roles}
          required
          onChange={(roleId) => setDraft({ ...draft, roleId })}
        />
        {draft.userClass === 'BR' ? (
          <label>
            {t('access.assignment.level')}
            <Select
              aria-label={t('access.assignment.level')}
              value={draft.level}
              options={[
                { value: 'branch', label: t('access.assignment.branchLevel') },
                { value: 'company', label: t('access.assignment.companyLevel') },
              ]}
              onChange={(level) => setDraft({ ...draft, level, target: '' })}
            />
          </label>
        ) : null}
        {draft.userClass === 'RO' || draft.userClass === 'BR' ? (
          <LookupSelect
            labelKey={targetLabel}
            name="fulfil-target"
            value={draft.target}
            options={targets}
            required
            onChange={(target) => setDraft({ ...draft, target })}
          />
        ) : null}
        <LookupSelect
          labelKey="access.fulfil.defaultBranch"
          name="fulfil-default-branch"
          value={draft.defaultBranchId}
          options={branches}
          optional
          onChange={(defaultBranchId) => setDraft({ ...draft, defaultBranchId })}
        />
        <TextField
          labelKey="form.field.email"
          name="fulfil-email"
          value={draft.email}
          optional
          onChange={(email) => setDraft({ ...draft, email })}
        />
        <IdentityCheckFields
          draft={draft.check}
          disabled={busy}
          onChange={(check) => setDraft({ ...draft, check })}
        />
      </FormDialog>
    </div>
  );
}
