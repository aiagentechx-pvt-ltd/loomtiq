import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ColDef } from 'ag-grid-community';
import { z } from 'zod';
import {
  createUserSchema,
  identityCheckMethods,
  identityCheckSchema,
  updateUserSchema,
  userDataSchema,
  type AssignmentInput,
  type RoleData,
  type TemporaryPasswordIssue,
  type UserData,
} from '@loomtiq/contracts';
import {
  Button,
  diffConflict,
  EntityDrawer,
  EntityForm,
  formIsReadOnly,
  Input,
  LookupSelect,
  ReviewDialog,
  SaveConflictView,
  Select,
  Stack,
  TextField,
  UnsavedChangesGuard,
  type ActionGrant,
  type ChangedMark,
  type ConflictFieldView,
  type EntityFormHandle,
  type FormField,
  type WriteFailure,
} from '@loomtiq/ui/form';
import { ListPage, type ListRequest, type ListResponse } from '@loomtiq/ui/grid';
import { translate, useBranchClock, type MessageKey } from '@loomtiq/ui/shell';
import { accessScreenActions } from './actions';
import { initialsOf } from './initials';
import type { AdminListQuery, AdminResult, AssignmentPlace, UserAdminApi } from './admin-api';
import { presentFailure, thrownFailure } from './failure';
import { usePasswordReset } from './use-password-reset';

/** Text fields only. `.pick` rejects the assignment refinement on the write schema. */
const createUserFieldsSchema = z.object({
  employeeCode: createUserSchema.shape.employeeCode,
  displayName: createUserSchema.shape.displayName,
  email: createUserSchema.shape.email,
});

const updateUserFieldsSchema = z.object({
  email: updateUserSchema.shape.email,
  displayName: updateUserSchema.shape.displayName,
  version: updateUserSchema.shape.version,
});

const USER_FIELDS = [
  { name: 'displayName', labelKey: 'form.field.displayName', required: true },
  { name: 'email', labelKey: 'form.field.email', optional: true },
] as const satisfies readonly FormField[];

const CREATE_FIELDS = [
  { name: 'employeeCode', labelKey: 'form.field.employeeCode', required: true },
  ...USER_FIELDS,
] as const satisfies readonly FormField[];

const CHECK_METHOD_KEYS: Record<(typeof identityCheckMethods)[number], MessageKey> = {
  'id-card-seen': 'access.identityCheck.method.id-card-seen',
  'video-call': 'access.identityCheck.method.video-call',
  'known-in-person': 'access.identityCheck.method.known-in-person',
};

const USER_SORT: Record<string, string> = {
  displayName: 'name',
  employeeCode: 'employeeCode',
  email: 'email',
  updatedAt: 'updatedAt',
};

/** A name with its initials. The initials are decoration: the name is the text. */
function PersonCell({ value }: { value?: string | null }) {
  const name = value ?? '';
  return (
    <span className="lq-person">
      <span className="lq-avatar" aria-hidden="true">
        {initialsOf(name)}
      </span>
      <span>{name}</span>
    </span>
  );
}

/** The edit drawer's title: who the record is, with the employee code that cannot change. */
function UserTitle({ user }: { user: UserData }) {
  return (
    <span className="lq-person">
      <span className="lq-avatar" data-size="large" aria-hidden="true">
        {initialsOf(user.displayName)}
      </span>
      <span className="lq-title-stack">
        <span>{user.displayName}</span>{' '}
        <small>{translate('access.user.codeLine', { code: user.employeeCode })}</small>
      </span>
    </span>
  );
}

interface DraftAssignment {
  key: string;
  level: AssignmentInput['level'];
  roleId: string;
  roleCode: string;
  roleName: string;
  branchId: string;
  companyId: string;
}

/** What the desk fills in before a temporary password is issued. The time of the check is taken at submit. */
export interface IdentityCheckDraft {
  checkedBy: string;
  method: (typeof identityCheckMethods)[number] | '';
}

export const EMPTY_CHECK: IdentityCheckDraft = { checkedBy: '', method: '' };

export function checkBody(draft: IdentityCheckDraft) {
  return {
    checkedBy: draft.checkedBy,
    method: draft.method,
    checkedAt: new Date().toISOString(),
  };
}

/** A password that has just been issued. It lives in this state only until its dialog closes. */
export interface IssuedView {
  name: string;
  issue: TemporaryPasswordIssue;
}

export function IdentityCheckFields({
  draft,
  disabled,
  errors,
  children,
  onChange,
}: {
  draft: IdentityCheckDraft;
  disabled: boolean;
  errors?: { method?: string; checkedBy?: string };
  /** An extra row after the two fields, such as when the check was made. */
  children?: ReactNode;
  onChange: (next: IdentityCheckDraft) => void;
}) {
  return (
    <fieldset className="lq-form-section">
      <legend>{translate('access.identityCheck.heading')}</legend>
      <p className="lq-section-note">{translate('access.identityCheck.intro')}</p>
      <div className="lq-field-row">
        <label className="lq-select-field">
          <span aria-hidden="true">{translate('access.identityCheck.method')}</span>
          <Select
            aria-label={translate('access.identityCheck.method')}
            value={draft.method === '' ? undefined : draft.method}
            disabled={disabled}
            options={identityCheckMethods.map((method) => ({
              value: method,
              label: translate(CHECK_METHOD_KEYS[method]),
            }))}
            onChange={(value) => onChange({ ...draft, method: value })}
          />
        </label>
        <TextField
          labelKey="access.identityCheck.checkedBy"
          name="identityCheck.checkedBy"
          value={draft.checkedBy}
          disabled={disabled}
          required
          error={errors?.checkedBy}
          onChange={(value) => onChange({ ...draft, checkedBy: value })}
        />
      </div>
      {errors?.method ? (
        <p role="alert" className="lq-field-error">
          {errors.method}
        </p>
      ) : null}
      {children}
    </fieldset>
  );
}

type CopyState = 'idle' | 'done' | 'failed';

function useCopyPassword(password: string) {
  const [copied, setCopied] = useState<CopyState>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  }
  return { copied, copy };
}

/** Who the password is for, the password, whether it was copied, the warning and the expiry. */
function IssuedPassword({
  view,
  copied,
  copyButton,
}: {
  view: IssuedView;
  copied: CopyState;
  copyButton?: ReactNode;
}) {
  const clock = useBranchClock();
  return (
    <>
      <p className="lq-section-note">
        {translate('access.temporaryPassword.intro', { name: view.name })}
      </p>
      <div className="lq-secret">
        <code>{view.issue.temporaryPassword}</code>
        {copyButton}
      </div>
      <p role="status" className="lq-section-note">
        {copied === 'done' ? translate('access.temporaryPassword.copied') : null}
        {copied === 'failed' ? translate('access.temporaryPassword.copyFailed') : null}
      </p>
      <p role="alert" className="lq-warning-note">
        {translate('access.temporaryPassword.warning')}
      </p>
      <p className="lq-section-note">
        {translate('access.temporaryPassword.expires', {
          when: clock.formatDateTime(view.issue.expiresAt),
        })}
      </p>
    </>
  );
}

/** Shown once, with a copy button. Nothing here is written to storage or logged. */
export function TemporaryPasswordPanel({ view }: { view: IssuedView }) {
  const { copied, copy } = useCopyPassword(view.issue.temporaryPassword);
  return (
    <section aria-label={translate('access.temporaryPassword.heading')} className="lq-secret-panel">
      <h3>{translate('access.temporaryPassword.heading')}</h3>
      <IssuedPassword
        view={view}
        copied={copied}
        copyButton={
          <Button
            primary
            onClick={() => {
              void copy();
            }}
          >
            {translate('access.temporaryPassword.copy')}
          </Button>
        }
      />
    </section>
  );
}

/** The same content in a dialog. A click outside or Esc keeps it open: the password cannot be read again. */
export function TemporaryPasswordDialog({
  view,
  onClose,
}: {
  view: IssuedView;
  onClose: () => void;
}) {
  const { copied, copy } = useCopyPassword(view.issue.temporaryPassword);
  return (
    <ReviewDialog
      open
      title={translate('access.temporaryPassword.heading')}
      cancelLabel={translate('access.devices.done')}
      confirmLabel={translate('access.temporaryPassword.copy')}
      keepOpenOnOutside
      onCancel={onClose}
      onConfirm={() => {
        void copy();
      }}
    >
      <div className="lq-secret-panel">
        <IssuedPassword view={view} copied={copied} />
      </div>
    </ReviewDialog>
  );
}

interface UserConflict {
  changedBy: string;
  changedAt: string;
  fields: ConflictFieldView[];
}

export interface UserScreenProps {
  api: UserAdminApi;
  grants: readonly ActionGrant[];
  edit: string | null;
  onEdit: (id: string | null) => void;
  showHeader?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  leaving?: boolean;
  onLeavingStay?: () => void;
  onLeavingLeave?: () => void;
  /** Host content shown in the drawer under an existing person, never under a new one. */
  personExtra?: (person: Pick<UserData, 'id' | 'displayName' | 'active' | 'userKind'>) => ReactNode;
}

function emptyAssignment(): DraftAssignment {
  return {
    key: `new-${crypto.randomUUID()}`,
    level: 'corporate',
    roleId: '',
    roleCode: '',
    roleName: '',
    branchId: '',
    companyId: '',
  };
}

function toDrafts(user: UserData): DraftAssignment[] {
  if (user.assignments.length === 0) {
    return [emptyAssignment()];
  }
  return user.assignments.map((row) => ({
    key: row.id,
    level: row.level,
    roleId: row.roleId,
    roleCode: row.roleCode,
    roleName: row.roleName,
    branchId: row.branchId ?? '',
    companyId: row.companyId ?? '',
  }));
}

function toInputs(rows: readonly DraftAssignment[]): AssignmentInput[] {
  return rows.map((row) => ({
    level: row.level,
    roleId: row.roleId,
    branchId: row.level === 'branch' ? row.branchId : null,
    companyId: row.level === 'company' ? row.companyId : null,
  }));
}

function assignmentValue(rows: readonly DraftAssignment[]): string {
  return JSON.stringify(toInputs(rows));
}

function listQuery(request: ListRequest): AdminListQuery {
  const search = request.search.trim();
  return {
    status: request.status,
    search: search.length > 0 ? search : undefined,
    page: request.page,
    pageSize: request.pageSize,
    sortField: USER_SORT[request.sortField] ?? 'name',
    sortDirection: request.sortDirection,
  };
}

function changedMarks(fields: readonly ConflictFieldView[]): ChangedMark[] {
  return fields
    .filter((field) => field.serverChanged && field.id !== 'assignments')
    .map((field) => ({
      name: field.id,
      previous: field.previous ?? '',
      untouched: Boolean(field.previous) && !field.userEdited,
    }));
}

/** Branches by name and code. A saved id the list does not hold stays, shown as the id. */
function branchOptions(places: readonly AssignmentPlace[], current: string) {
  const options = places.map((place) => ({
    value: place.id,
    label: `${place.name} · ${place.code}`,
  }));
  return current && !places.some((place) => place.id === current)
    ? [...options, { value: current, label: current }]
    : options;
}

/** The distinct companies of the branches, by name. A saved id not among them stays, as the id. */
function companyOptions(places: readonly AssignmentPlace[], current: string) {
  const byId = new Map<string, string>();
  for (const place of places) {
    byId.set(place.companyId, place.companyName);
  }
  const options = [...byId].map(([value, label]) => ({ value, label }));
  return current && !byId.has(current) ? [...options, { value: current, label: current }] : options;
}

function roleChoices(roles: readonly RoleData[], drafts: readonly DraftAssignment[]): RoleData[] {
  const byId = new Map(roles.map((role) => [role.id, role]));
  for (const draft of drafts) {
    if (draft.roleId.length > 0 && !byId.has(draft.roleId)) {
      byId.set(draft.roleId, {
        id: draft.roleId,
        code: draft.roleCode || draft.roleId,
        name: draft.roleName || draft.roleCode || draft.roleId,
        active: false,
        version: 1,
        updatedAt: '',
        permissionKeys: [],
      });
    }
  }
  return [...byId.values()].sort((left, right) => left.code.localeCompare(right.code));
}

export function UserScreen({
  api,
  grants,
  edit,
  onEdit,
  showHeader = true,
  onDirtyChange,
  leaving = false,
  onLeavingStay,
  onLeavingLeave,
  personExtra,
}: UserScreenProps) {
  const actions = accessScreenActions(grants, 'users');
  const [record, setRecord] = useState<UserData | null>(null);
  const [missing, setMissing] = useState(false);
  const [drafts, setDrafts] = useState<DraftAssignment[]>([emptyAssignment()]);
  const [roles, setRoles] = useState<RoleData[]>([]);
  const [roleRestricted, setRoleRestricted] = useState(0);
  const [roleProblem, setRoleProblem] = useState<string | null>(null);
  /** Null until the branches load, and if they fail: the fields then take a typed id. */
  const [places, setPlaces] = useState<AssignmentPlace[] | null>(null);
  const [conflict, setConflict] = useState<UserConflict | null>(null);
  const [failure, setFailure] = useState<WriteFailure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [check, setCheck] = useState<IdentityCheckDraft>(EMPTY_CHECK);
  /** `recordId` is the open record (`edit`) the password was asked for on. */
  const [issued, setIssued] = useState<(IssuedView & { recordId: string }) | null>(null);
  const passwordReset = usePasswordReset(api);
  /** Why no password was shown. It sits by the button: the form shows a failure only once it was submitted. */
  const [resetProblem, setResetProblem] = useState<string | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [assignmentsDirty, setAssignmentsDirty] = useState(false);
  const [closing, setClosing] = useState(false);
  const [reload, setReload] = useState(0);
  const [replacement, setReplacement] = useState<{ row: UserData; token: number } | undefined>();
  const [generation, setGeneration] = useState(0);
  const baseline = useRef<UserData | null>(null);
  const draftsRef = useRef(drafts);
  const formRef = useRef<EntityFormHandle>(null);
  const recordRef = useRef(record);
  const editRef = useRef(edit);
  const onDirtyRef = useRef(onDirtyChange);
  const finishReset = useRef(passwordReset.finish);
  draftsRef.current = drafts;
  recordRef.current = record;
  editRef.current = edit;
  onDirtyRef.current = onDirtyChange;
  finishReset.current = passwordReset.finish;

  useEffect(() => {
    let cancelled = false;
    setCheck(EMPTY_CHECK);
    setIssued(null);
    setResetProblem(null);
    finishReset.current();
    if (!edit || edit === 'new') {
      setRecord(null);
      setMissing(false);
      setDrafts([emptyAssignment()]);
      setAssignmentsDirty(false);
      setConflict(null);
      setFailure(null);
      baseline.current = null;
      return () => {
        cancelled = true;
      };
    }
    void api.getUser(edit).then((result) => {
      if (cancelled) {
        return;
      }
      if (!result.ok) {
        setRecord(null);
        setMissing(result.failure.code === 'WRITE-002');
        if (result.failure.code === 'AUTH-010') {
          setNotice(presentFailure(result.failure, []).message);
        }
        return;
      }
      setRecord(result.data);
      setDrafts(toDrafts(result.data));
      setAssignmentsDirty(false);
      setMissing(false);
      baseline.current = result.data;
      setConflict(null);
      setFailure(null);
    });
    return () => {
      cancelled = true;
    };
  }, [api, edit, generation]);

  useEffect(() => {
    let cancelled = false;
    void api
      .listRoles({
        status: 'active',
        page: 1,
        pageSize: 100,
        sortField: 'code',
        sortDirection: 'asc',
      })
      .then((result) => {
        if (cancelled) {
          return;
        }
        if (!result.ok) {
          setRoleProblem(result.failure.code);
          return;
        }
        setRoles(result.data.rows);
        setRoleRestricted(Math.max(0, result.data.total - result.data.rows.length));
        setRoleProblem(null);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(() => {
    let cancelled = false;
    api.listPlaces().then(
      (result) => {
        if (!cancelled) {
          setPlaces(result.ok ? result.data : null);
        }
      },
      () => {
        if (!cancelled) {
          setPlaces(null);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api]);

  const dirty = Boolean(edit) && (formDirty || assignmentsDirty || conflict !== null);
  useEffect(() => {
    onDirtyRef.current?.(dirty);
  }, [dirty]);

  const columns = useMemo<ColDef<UserData>[]>(
    () => [
      {
        field: 'employeeCode',
        headerName: translate('form.field.employeeCode'),
        flex: 1,
      },
      {
        field: 'displayName',
        headerName: translate('form.field.displayName'),
        sort: 'asc',
        flex: 2,
        cellRenderer: PersonCell,
      },
      {
        field: 'email',
        headerName: translate('form.field.email'),
        flex: 2,
      },
      {
        field: 'updatedAt',
        headerName: translate('list.column.updated'),
        type: 'dateTime',
        flex: 1,
      },
    ],
    [],
  );

  const mode = edit === 'new' ? 'create' : 'edit';
  const readOnly = formIsReadOnly(actions, mode);
  const open = edit === 'new' || (edit !== null && record !== null);
  const recordLabel =
    mode === 'create'
      ? translate('form.drawer.create')
      : (record?.displayName ?? translate('form.drawer.edit'));
  const choices = roleChoices(roles, drafts);

  async function load(request: ListRequest): Promise<ListResponse<UserData>> {
    const current = await api.listUsers(listQuery(request));
    if (!current.ok) {
      if (current.failure.code === 'AUTH-010') {
        const message = presentFailure(current.failure, []).message;
        setNotice(message);
        throw new Error(message);
      }
      throw new Error(current.failure.message);
    }
    return {
      rows: current.data.rows,
      total: current.data.total,
      activeCount: current.data.activeCount,
      inactiveCount: current.data.inactiveCount,
    };
  }

  async function save(values: {
    employeeCode?: string;
    email: string | null;
    displayName: string;
  }): Promise<boolean> {
    const currentEdit = editRef.current;
    const current = recordRef.current;
    const currentDrafts = draftsRef.current;
    if (!currentEdit || readOnly) {
      return false;
    }
    const assignments = toInputs(currentDrafts);
    const body =
      currentEdit === 'new'
        ? {
            employeeCode: values.employeeCode ?? '',
            email: values.email ?? '',
            displayName: values.displayName,
            identityCheck: checkBody(check),
            assignments,
          }
        : current
          ? {
              email: values.email ?? '',
              displayName: values.displayName,
              version: current.version,
              assignments,
            }
          : null;
    if (!body) {
      return false;
    }
    const parsed = (currentEdit === 'new' ? createUserSchema : updateUserSchema).safeParse(body);
    if (!parsed.success) {
      setFailure(
        presentFailure(
          {
            code: 'WRITE-001',
            message: parsed.error.issues[0]?.message ?? 'The request is not valid.',
            fields: parsed.error.issues.map((issue) => ({
              field: issue.path.map(String).join('.'),
              message: issue.message,
            })),
          },
          currentEdit === 'new'
            ? ['employeeCode', 'email', 'displayName']
            : ['email', 'displayName'],
        ),
      );
      return false;
    }
    if (currentEdit === 'new') {
      const created = await api.createUser(parsed.data);
      if (created.ok) {
        setIssued({
          recordId: currentEdit,
          name: values.displayName,
          issue: created.data.issued,
        });
      }
      return applySave(
        created.ok ? { ok: true, data: created.data.user } : created,
        values,
        currentDrafts,
        current,
        false,
      );
    }
    const result = await api.updateUser(currentEdit, parsed.data);
    return applySave(result, values, currentDrafts, current, true);
  }

  async function resetPassword() {
    const current = recordRef.current;
    if (!current || readOnly || passwordReset.issuing) {
      return;
    }
    setResetProblem(null);
    const parsed = identityCheckSchema.safeParse(checkBody(check));
    if (!parsed.success) {
      setResetProblem(parsed.error.issues[0]?.message ?? 'The request is not valid.');
      return;
    }
    const result = await passwordReset.issue(current.id, parsed.data);
    if (!result.ok) {
      // An answer that came after the user left that record says nothing about the one open now.
      if (editRef.current === current.id) {
        setResetProblem(presentFailure(result.failure, []).message);
      }
      return;
    }
    setIssued({ recordId: current.id, name: current.displayName, issue: result.data });
  }

  function applySave(
    result: AdminResult<UserData>,
    values: { email: string | null; displayName: string },
    currentDrafts: readonly DraftAssignment[],
    current: UserData | null,
    closeOnSuccess: boolean,
  ): boolean {
    if (result.ok) {
      setConflict(null);
      setFailure(null);
      setNotice(null);
      setFormDirty(false);
      setAssignmentsDirty(false);
      onDirtyRef.current?.(false);
      if (closeOnSuccess) {
        const saved = result.data;
        setReplacement((previous) => ({ row: saved, token: (previous?.token ?? 0) + 1 }));
        onEdit(null);
      } else {
        setReload((value) => value + 1);
      }
      return true;
    }
    if (result.failure.code === 'AUTH-010') {
      const message = presentFailure(result.failure, []).message;
      setNotice(message);
      setFailure({ code: 'AUTH-010', message });
      return false;
    }
    const server =
      result.failure.code === 'WRITE-003' && result.failure.conflict
        ? userDataSchema.safeParse(result.failure.conflict.server)
        : null;
    if (
      result.failure.code === 'WRITE-003' &&
      result.failure.conflict &&
      server?.success &&
      current
    ) {
      const loaded = baseline.current ?? current;
      const fields = diffConflict({
        loaded: {
          email: loaded.email ?? '',
          displayName: loaded.displayName,
          assignments: assignmentValue(toDrafts(loaded)),
        },
        draft: {
          email: values.email ?? '',
          displayName: values.displayName,
          assignments: assignmentValue(currentDrafts),
        },
        server: {
          email: server.data.email ?? '',
          displayName: server.data.displayName,
          assignments: assignmentValue(toDrafts(server.data)),
        },
        fields: [
          { name: 'email', label: translate('form.field.email') },
          { name: 'displayName', label: translate('form.field.displayName') },
          { name: 'assignments', label: translate('access.assignment.heading') },
        ],
      });
      baseline.current = server.data;
      setRecord(server.data);
      setDrafts(toDrafts(server.data));
      setAssignmentsDirty(false);
      setConflict({
        changedBy: result.failure.conflict.changedBy.displayName,
        changedAt: result.failure.conflict.changedAt,
        fields,
      });
      setFailure(null);
      return false;
    }
    setFailure(
      presentFailure(result.failure, ['employeeCode', 'email', 'displayName']) as WriteFailure,
    );
    return false;
  }

  function requestClose() {
    if (formDirty || assignmentsDirty || conflict) {
      setClosing(true);
      return;
    }
    onEdit(null);
  }

  function closeIssued() {
    if (issued?.recordId === edit) {
      // Closing the record clears `issued`. Clearing it here first would show the drawer again.
      onEdit(null);
      return;
    }
    // The answer came after the user left that record: whatever is open now stays open.
    setIssued(null);
  }

  function stay() {
    setClosing(false);
    onLeavingStay?.();
  }

  function discard() {
    setClosing(false);
    setConflict(null);
    setFailure(null);
    setFormDirty(false);
    setAssignmentsDirty(false);
    onDirtyRef.current?.(false);
    if (conflict && !leaving) {
      setGeneration((value) => value + 1);
      onLeavingStay?.();
      return;
    }
    onEdit(null);
    onLeavingLeave?.();
  }

  async function saveFromGuard() {
    const ok = await formRef.current?.submit();
    setClosing(false);
    if (ok) {
      onLeavingLeave?.();
      return;
    }
    onLeavingStay?.();
  }

  function reapply(id: string) {
    const field = conflict?.fields.find((item) => item.id === id);
    if (!field || field.userValue === undefined) {
      return;
    }
    if (id === 'assignments') {
      const parsed = JSON.parse(field.userValue) as AssignmentInput[];
      setDrafts(
        parsed.map((row) => ({
          key: `reapply-${crypto.randomUUID()}`,
          level: row.level,
          roleId: row.roleId,
          roleCode: '',
          roleName: '',
          branchId: row.branchId ?? '',
          companyId: row.companyId ?? '',
        })),
      );
      setAssignmentsDirty(true);
      return;
    }
    formRef.current?.setField(id, field.userValue);
    formRef.current?.focusField(id);
  }

  function reapplyAll() {
    for (const field of conflict?.fields ?? []) {
      if (field.userEdited) {
        reapply(field.id);
      }
    }
  }

  async function changeActive(rows: UserData[], active: boolean) {
    for (const row of rows) {
      const result = await (active
        ? api.reactivateUser(row.id, { version: row.version })
        : api.deactivateUser(row.id, { version: row.version }));
      if (!result.ok) {
        setReload((value) => value + 1);
        if (result.failure.code === 'AUTH-010') {
          setNotice(presentFailure(result.failure, []).message);
        }
        throw thrownFailure(result.failure);
      }
    }
    setReload((value) => value + 1);
  }

  function updateDraft(key: string, patch: Partial<DraftAssignment>) {
    setDrafts((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    setAssignmentsDirty(true);
  }

  const formKey = `${edit ?? 'closed'}:${record?.version ?? 0}:${generation}`;
  const marks = conflict ? changedMarks(conflict.fields) : undefined;
  const assignments = (
    <fieldset className="lq-form-section">
      <legend>{translate('access.assignment.heading')}</legend>
      {roleProblem ? (
        <p role="alert">{translate('access.assignment.rolesUnavailable', { code: roleProblem })}</p>
      ) : null}
      {drafts.map((row, index) => (
        <div key={row.key} className="lq-assignment-row">
          <label className="lq-select-field">
            <span aria-hidden="true">{translate('access.assignment.level')}</span>
            <Select
              aria-label={`${translate('access.assignment.level')} ${index + 1}`}
              value={row.level}
              disabled={readOnly}
              options={[
                { value: 'corporate', label: translate('access.assignment.corporate') },
                { value: 'branch', label: translate('access.assignment.branchLevel') },
                { value: 'company', label: translate('access.assignment.companyLevel') },
              ]}
              onChange={(value) => {
                updateDraft(row.key, { level: value });
              }}
            />
          </label>
          <LookupSelect
            labelKey="access.assignment.role"
            name={`assignment-role-${index + 1}`}
            value={row.roleId}
            disabled={readOnly}
            options={choices.map((role) => ({ value: role.id, label: role.name }))}
            restrictedCount={roleRestricted > 0 ? roleRestricted : undefined}
            onChange={(value) => {
              const role = choices.find((item) => item.id === value);
              updateDraft(row.key, {
                roleId: value,
                roleCode: role?.code ?? '',
                roleName: role?.name ?? '',
              });
            }}
          />
          {row.level === 'branch' ? (
            <label className="lq-select-field">
              <span aria-hidden="true">{translate('access.assignment.branch')}</span>
              {places ? (
                <Select
                  aria-label={`${translate('access.assignment.branch')} ${index + 1}`}
                  value={row.branchId === '' ? undefined : row.branchId}
                  disabled={readOnly}
                  options={branchOptions(places, row.branchId)}
                  onChange={(value) => updateDraft(row.key, { branchId: value })}
                />
              ) : (
                <Input
                  aria-label={`${translate('access.assignment.branch')} ${index + 1}`}
                  value={row.branchId}
                  disabled={readOnly}
                  onChange={(value) => updateDraft(row.key, { branchId: value })}
                />
              )}
            </label>
          ) : null}
          {row.level === 'company' ? (
            <label className="lq-select-field">
              <span aria-hidden="true">{translate('access.assignment.company')}</span>
              {places ? (
                <Select
                  aria-label={`${translate('access.assignment.company')} ${index + 1}`}
                  value={row.companyId === '' ? undefined : row.companyId}
                  disabled={readOnly}
                  options={companyOptions(places, row.companyId)}
                  onChange={(value) => updateDraft(row.key, { companyId: value })}
                />
              ) : (
                <Input
                  aria-label={`${translate('access.assignment.company')} ${index + 1}`}
                  value={row.companyId}
                  disabled={readOnly}
                  onChange={(value) => updateDraft(row.key, { companyId: value })}
                />
              )}
            </label>
          ) : null}
          {readOnly || drafts.length === 1 ? null : (
            <Button
              kind="text"
              onClick={() => {
                setDrafts((current) => current.filter((item) => item.key !== row.key));
                setAssignmentsDirty(true);
              }}
            >
              {translate('access.assignment.remove')}
            </Button>
          )}
        </div>
      ))}
      {readOnly ? null : (
        <Button
          kind="link"
          onClick={() => {
            setDrafts((current) => [...current, emptyAssignment()]);
            setAssignmentsDirty(true);
          }}
        >
          {translate('access.assignment.add')}
        </Button>
      )}
    </fieldset>
  );
  const identityCheck = (
    <IdentityCheckFields draft={check} disabled={readOnly} onChange={setCheck} />
  );
  const resetSection =
    mode === 'edit' && record && !readOnly ? (
      <fieldset className="lq-form-section">
        <legend>{translate('access.resetPassword.heading')}</legend>
        {record.active ? (
          <>
            {identityCheck}
            {resetProblem ? <p role="alert">{resetProblem}</p> : null}
            <Button
              disabled={passwordReset.issuing}
              onClick={() => {
                void resetPassword();
              }}
            >
              {translate('access.resetPassword.action')}
            </Button>
          </>
        ) : (
          <p className="lq-section-note">{translate('access.resetPassword.inactive')}</p>
        )}
      </fieldset>
    ) : null;
  const form = (
    <div className="lq-drawer-form">
      {mode === 'create' ? (
        <EntityForm
          key={formKey}
          id="user-form"
          schema={createUserFieldsSchema}
          defaultValues={{ employeeCode: '', email: '', displayName: '' }}
          fields={CREATE_FIELDS}
          readOnly={readOnly}
          hideActions
          failure={failure}
          changed={marks}
          formRef={formRef}
          onDirtyChange={setFormDirty}
          onSubmit={save}
        >
          {identityCheck}
          {assignments}
        </EntityForm>
      ) : (
        <EntityForm
          key={formKey}
          id="user-form"
          schema={updateUserFieldsSchema}
          defaultValues={{
            email: record?.email ?? '',
            displayName: record?.displayName ?? '',
            version: record?.version ?? 1,
          }}
          fields={USER_FIELDS}
          readOnly={readOnly}
          hideActions
          failure={failure}
          changed={marks}
          formRef={formRef}
          onDirtyChange={setFormDirty}
          onSubmit={save}
        >
          {assignments}
          {resetSection}
        </EntityForm>
      )}
    </div>
  );
  const extra = mode === 'edit' && record && personExtra ? personExtra(record) : null;
  const drawerBody = extra ? (
    <Stack>
      {form}
      {extra}
    </Stack>
  ) : (
    form
  );

  return (
    <>
      {notice ? <p role="alert">{notice}</p> : null}
      <ListPage<UserData>
        titleKey="list.entity.Users"
        entityKey="list.entity.users"
        recordKey="list.entity.user"
        showHeader={showHeader}
        columns={columns}
        actions={actions}
        reloadToken={reload}
        replaceRow={replacement}
        codeOf={(row) => row.employeeCode}
        load={load}
        onCreate={
          actions.create
            ? () => {
                onEdit('new');
              }
            : undefined
        }
        onEdit={(row) => {
          onEdit(row.id);
        }}
        onDeactivate={(rows) => changeActive(rows, false)}
        onReactivate={(rows) => changeActive(rows, true)}
      />
      {missing ? <p role="alert">{translate('form.notFound')}</p> : null}
      <EntityDrawer
        open={open && issued === null}
        mode={mode}
        width={640}
        title={
          mode === 'create' ? (
            translate('page.primary', { entity: translate('list.entity.user') })
          ) : record ? (
            <UserTitle user={record} />
          ) : undefined
        }
        formId="user-form"
        readOnly={readOnly}
        primaryKey={conflict ? 'conflict.save' : mode === 'create' ? 'form.create' : 'form.save'}
        onClose={requestClose}
      >
        {conflict ? (
          <SaveConflictView
            changedBy={conflict.changedBy}
            changedAt={conflict.changedAt}
            fields={conflict.fields}
            onReapply={reapply}
            onReapplyAll={reapplyAll}
            onSave={() => {
              void formRef.current?.submit();
            }}
          >
            {drawerBody}
          </SaveConflictView>
        ) : (
          drawerBody
        )}
      </EntityDrawer>
      {issued ? <TemporaryPasswordDialog view={issued} onClose={closeIssued} /> : null}
      <UnsavedChangesGuard
        open={closing || leaving}
        record={recordLabel}
        onStay={stay}
        onDiscard={discard}
        onSave={() => {
          void saveFromGuard();
        }}
      />
    </>
  );
}
