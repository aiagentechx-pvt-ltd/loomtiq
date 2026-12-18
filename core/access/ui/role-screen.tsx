import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createRoleSchema,
  updateRoleSchema,
  type RoleData,
  type RolePeopleData,
} from '@loomtiq/contracts';
import {
  Button,
  ConfirmDialog,
  Input,
  Tabs,
  UnsavedChangesGuard,
  type ActionGrant,
} from '@loomtiq/ui/form';
import { translate } from '@loomtiq/ui/shell';
import { accessScreenActions } from './actions';
import type { AdminFailure, PermissionChoice, RoleAdminApi } from './admin-api';
import { presentFailure } from './failure';
import { buildMatrix, diffGrants, knownKeys, withKey } from './matrix';
import { RoleMatrix } from './role-matrix';
import { RoleSaveDialog } from './role-save-dialog';

export interface RoleScreenProps {
  api: RoleAdminApi;
  grants: readonly ActionGrant[];
  /** The role on screen: its id, `new` for a role being made, or null for none. */
  edit: string | null;
  onEdit: (id: string | null) => void;
  showHeader?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  leaving?: boolean;
  onLeavingStay?: () => void;
  onLeavingLeave?: () => void;
}

interface Roles {
  active: RoleData[];
  inactive: RoleData[];
}

/** Where to go once the unsaved changes are saved or dropped. */
type Exit = { kind: 'select'; id: string | null } | { kind: 'leave' };

interface Confirm {
  people: RolePeopleData | null;
  /** The people list was refused or failed, so the dialog shows a count only. */
  restricted: boolean;
  busy: boolean;
}

const ROLE_PAGE = {
  page: 1,
  pageSize: 100 as const,
  sortField: 'name',
  sortDirection: 'asc' as const,
};

/**
 * The lists with the saved role in its place, or null when the list row is missing or is not the
 * version the save started from (the role changed since the lists were read).
 */
function withSavedRole(roles: Roles | null, saved: RoleData, sentVersion: number): Roles | null {
  if (!roles) {
    return null;
  }
  const swap = (rows: RoleData[]) =>
    rows.map((row) => (row.id === saved.id ? { ...saved, userCount: row.userCount } : row));
  const listed = (rows: RoleData[]) =>
    rows.some((row) => row.id === saved.id && row.version === sentVersion);
  if (listed(roles.active)) {
    return { ...roles, active: swap(roles.active) };
  }
  if (listed(roles.inactive)) {
    return { ...roles, inactive: swap(roles.inactive) };
  }
  return null;
}

function userCountLabel(count: number): string {
  return count === 1
    ? translate('access.matrix.oneUser')
    : translate('access.matrix.users', { count: String(count) });
}

/** The role matrix: roles on the left, a module's screens and the seven actions on the right. */
export function RoleScreen({
  api,
  grants,
  edit,
  onEdit,
  showHeader = true,
  onDirtyChange,
  leaving = false,
  onLeavingStay,
  onLeavingLeave,
}: RoleScreenProps) {
  const actions = accessScreenActions(grants, 'roles');
  const creating = edit === 'new';
  const [catalogue, setCatalogue] = useState<PermissionChoice[]>([]);
  const [roles, setRoles] = useState<Roles | null>(null);
  const [record, setRecord] = useState<RoleData | null>(null);
  const [missing, setMissing] = useState(false);
  const [keys, setKeys] = useState<string[]>([]);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [moduleKey, setModuleKey] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState<Exit | null>(null);
  const [saving, setSaving] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [reload, setReload] = useState(0);
  const [generation, setGeneration] = useState(0);
  const seed = useRef<{ keys: string[]; code: string; name: string } | null>(null);
  const afterSave = useRef<Exit | null>(null);
  const rolesRef = useRef(roles);
  rolesRef.current = roles;
  const onDirtyRef = useRef(onDirtyChange);
  onDirtyRef.current = onDirtyChange;

  const modules = useMemo(() => buildMatrix(catalogue), [catalogue]);
  const savedKeys = useMemo(
    () => (record ? knownKeys(catalogue, record.permissionKeys) : []),
    [catalogue, record],
  );
  const diff = useMemo(() => diffGrants(catalogue, savedKeys, keys), [catalogue, savedKeys, keys]);
  const dirty = creating
    ? keys.length > 0 || newCode !== '' || newName !== ''
    : record !== null && diff.count > 0;
  const readOnly = creating ? !actions.create : !actions.update;
  const shown = modules.find((item) => item.module === moduleKey) ?? modules[0];

  useEffect(() => {
    let cancelled = false;
    void api.listPermissions().then((result) => {
      if (!cancelled && result.ok) {
        setCatalogue(result.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      api.listRoles({ ...ROLE_PAGE, status: 'active' }),
      api.listRoles({ ...ROLE_PAGE, status: 'inactive' }),
    ]).then(([active, inactive]) => {
      if (cancelled) {
        return;
      }
      if (!active.ok) {
        setFailure(failureText(active.failure));
        return;
      }
      setRoles({ active: active.data.rows, inactive: inactive.ok ? inactive.data.rows : [] });
    });
    return () => {
      cancelled = true;
    };
  }, [api, reload]);

  useEffect(() => {
    let cancelled = false;
    setConflict(null);
    setFailure(null);
    setConfirm(null);
    if (!edit || edit === 'new') {
      const given = edit === 'new' ? seed.current : null;
      seed.current = null;
      setRecord(null);
      setMissing(false);
      setKeys(given?.keys ?? []);
      setNewCode(given?.code ?? '');
      setNewName(given?.name ?? '');
      return () => {
        cancelled = true;
      };
    }
    void api.getRole(edit).then((result) => {
      if (cancelled) {
        return;
      }
      if (!result.ok) {
        setRecord(null);
        setKeys([]);
        setMissing(result.failure.code === 'WRITE-002');
        if (result.failure.code !== 'WRITE-002') {
          setFailure(failureText(result.failure));
        }
        return;
      }
      setRecord(result.data);
      setKeys(result.data.permissionKeys);
      setMissing(false);
    });
    return () => {
      cancelled = true;
    };
  }, [api, edit, generation]);

  useEffect(() => {
    onDirtyRef.current?.(dirty);
  }, [dirty]);

  function failureText(value: AdminFailure): string {
    return presentFailure(value, []).message;
  }

  function requestExit(target: string | null) {
    if (dirty) {
      setPending({ kind: 'select', id: target });
      return;
    }
    onEdit(target);
  }

  function finish(exit: Exit | null) {
    if (exit?.kind === 'select') {
      onEdit(exit.id);
    } else if (exit?.kind === 'leave') {
      onLeavingLeave?.();
    }
  }

  function dropDrafts() {
    setKeys(record?.permissionKeys ?? []);
    setNewCode('');
    setNewName('');
    setConflict(null);
    setFailure(null);
  }

  function stay() {
    setPending(null);
    onLeavingStay?.();
  }

  function discard() {
    const exit: Exit = pending ?? { kind: 'leave' };
    dropDrafts();
    onDirtyRef.current?.(false);
    setPending(null);
    finish(exit);
  }

  function saveFromGuard() {
    afterSave.current = pending ?? { kind: 'leave' };
    setPending(null);
    setSaving(true);
    if (creating) {
      void create();
    } else {
      void openConfirm();
    }
  }

  async function openConfirm() {
    if (!record || readOnly || diff.count === 0) {
      setSaving(false);
      return;
    }
    setFailure(null);
    setConfirm({ people: null, restricted: false, busy: false });
    // A network failure counts as a refusal, so the confirm button does not stay held.
    const result = await api.listRolePeople(record.id).catch(() => ({ ok: false }) as const);
    setConfirm((current) =>
      current
        ? {
            ...current,
            restricted: !result.ok,
            people: result.ok ? result.data : { total: record.userCount ?? 0, people: [] },
          }
        : current,
    );
  }

  function keepEditing() {
    setConfirm(null);
    setSaving(false);
    if (afterSave.current?.kind === 'leave') {
      onLeavingStay?.();
    }
    afterSave.current = null;
  }

  async function confirmSave() {
    if (!record) {
      return;
    }
    const parsed = updateRoleSchema.safeParse({
      name: record.name,
      version: record.version,
      permissionKeys: knownKeys(catalogue, keys),
    });
    if (!parsed.success) {
      setConfirm(null);
      setSaving(false);
      setFailure(parsed.error.issues[0]?.message ?? translate('access.matrix.loadFailed'));
      return;
    }
    setConfirm((current) => (current ? { ...current, busy: true } : current));
    const result = await api.updateRole(record.id, parsed.data);
    setConfirm(null);
    setSaving(false);
    if (result.ok) {
      const exit = afterSave.current;
      afterSave.current = null;
      setRecord({ ...result.data, userCount: record.userCount });
      setKeys(result.data.permissionKeys);
      const swapped = withSavedRole(rolesRef.current, result.data, parsed.data.version);
      if (swapped) {
        setRoles(swapped);
      } else {
        setReload((value) => value + 1);
      }
      finish(exit);
      return;
    }
    handleFailure(result.failure);
  }

  async function create() {
    const parsed = createRoleSchema.safeParse({
      code: newCode,
      name: newName,
      permissionKeys: knownKeys(catalogue, keys),
    });
    if (!parsed.success) {
      setSaving(false);
      afterSave.current = null;
      setFailure(parsed.error.issues[0]?.message ?? translate('access.matrix.loadFailed'));
      return;
    }
    setFailure(null);
    const result = await api.createRole(parsed.data);
    setSaving(false);
    if (result.ok) {
      const exit = afterSave.current;
      afterSave.current = null;
      setReload((value) => value + 1);
      onDirtyRef.current?.(false);
      if (exit?.kind === 'select') {
        onEdit(exit.id);
      } else {
        if (exit?.kind === 'leave') {
          onLeavingLeave?.();
        }
        onEdit(result.data.id);
      }
      return;
    }
    handleFailure(result.failure);
  }

  function handleFailure(value: AdminFailure) {
    if (afterSave.current?.kind === 'leave') {
      onLeavingStay?.();
    }
    afterSave.current = null;
    const conflicting = value.code === 'WRITE-003' ? value.conflict : undefined;
    if (conflicting) {
      setFailure(null);
      setConflict(conflicting.changedBy.displayName);
      return;
    }
    setConflict(null);
    setFailure(failureText(value));
  }

  function copyAsNew() {
    if (!record) {
      return;
    }
    seed.current = {
      keys: knownKeys(catalogue, keys),
      code: `${record.code}-copy`,
      name: translate('access.matrix.copyOf', { role: record.name }),
    };
    onEdit('new');
  }

  async function changeActive(active: boolean) {
    if (!record) {
      return;
    }
    setDeactivating(false);
    const body = { version: record.version };
    const result = await (active
      ? api.reactivateRole(record.id, body)
      : api.deactivateRole(record.id, body));
    if (result.ok) {
      setReload((value) => value + 1);
      setGeneration((value) => value + 1);
      return;
    }
    handleFailure(result.failure);
  }

  function toggle(key: string, on: boolean) {
    setKeys((current) => withKey(current, key, on));
  }

  const heading = creating ? translate('access.matrix.newRole') : (record?.name ?? '');
  const people = confirm?.people ?? null;
  const userCount = record?.userCount ?? 0;

  return (
    <>
      {failure ? <p role="alert">{failure}</p> : null}
      <div className="lq-heading-row">
        {showHeader ? (
          <h1 className="lq-grow">{translate('access.matrix.title')}</h1>
        ) : (
          <span className="lq-grow" />
        )}
        {actions.create ? (
          <Button
            onClick={() => {
              requestExit('new');
            }}
          >
            {translate('access.matrix.newRole')}
          </Button>
        ) : null}
      </div>
      <div className="lq-split lq-split-card">
        <nav aria-label={translate('access.matrix.roles')} className="lq-split-nav">
          <RoleList roles={roles?.active ?? []} selected={edit} onSelect={requestExit} />
          {roles && roles.inactive.length > 0 ? (
            <>
              <h3 className="lq-nav-group">{translate('access.matrix.rolesInactive')}</h3>
              <RoleList roles={roles.inactive} selected={edit} onSelect={requestExit} />
            </>
          ) : null}
        </nav>
        <section
          aria-label={heading || translate('access.matrix.title')}
          className="lq-grow lq-split-detail"
        >
          {!edit ? <p className="lq-section-note">{translate('access.matrix.pick')}</p> : null}
          {missing ? <p role="alert">{translate('form.notFound')}</p> : null}
          {creating || record ? (
            <>
              <div className="lq-heading-row">
                <h2>{heading}</h2>
                {record ? (
                  <span className="lq-section-note">{userCountLabel(userCount)}</span>
                ) : null}
                {dirty ? (
                  <span role="status" className="lq-pending-chip">
                    {(creating ? keys.length : diff.count) === 1
                      ? translate('access.matrix.pendingOne')
                      : translate('access.matrix.pending', {
                          count: String(creating ? keys.length : diff.count),
                        })}
                  </span>
                ) : null}
                <span className="lq-grow" />
                {record && actions.create ? (
                  <Button onClick={copyAsNew}>{translate('access.matrix.copy')}</Button>
                ) : null}
                {record && actions.update ? (
                  record.active ? (
                    <Button
                      onClick={() => {
                        setDeactivating(true);
                      }}
                    >
                      {translate('access.matrix.deactivate')}
                    </Button>
                  ) : (
                    <Button
                      onClick={() => {
                        void changeActive(true);
                      }}
                    >
                      {translate('access.matrix.reactivate')}
                    </Button>
                  )
                ) : null}
                {record && actions.update ? (
                  <Button
                    primary
                    disabled={diff.count === 0}
                    onClick={() => {
                      void openConfirm();
                    }}
                  >
                    {translate('access.matrix.saveChanges')}
                  </Button>
                ) : null}
                {creating && actions.create ? (
                  <Button
                    primary
                    onClick={() => {
                      void create();
                    }}
                  >
                    {translate('access.matrix.create')}
                  </Button>
                ) : null}
              </div>
              {record && !record.active ? (
                <p className="lq-section-note">{translate('access.matrix.inactiveNote')}</p>
              ) : null}
              {conflict ? (
                <p role="alert" className="lq-warning-note">
                  {translate('access.matrix.conflict', { name: conflict })}{' '}
                  <Button
                    onClick={() => {
                      setGeneration((value) => value + 1);
                    }}
                  >
                    {translate('access.matrix.reload')}
                  </Button>
                </p>
              ) : null}
              {creating ? (
                <div className="lq-field-row">
                  <label>
                    <span>{translate('form.field.code')}</span>
                    <Input
                      aria-label={translate('form.field.code')}
                      value={newCode}
                      disabled={readOnly}
                      onChange={setNewCode}
                    />
                  </label>
                  <label>
                    <span>{translate('form.field.name')}</span>
                    <Input
                      aria-label={translate('form.field.name')}
                      value={newName}
                      disabled={readOnly}
                      onChange={setNewName}
                    />
                  </label>
                </div>
              ) : null}
              {shown ? (
                <>
                  <Tabs
                    aria-label={translate('access.matrix.modules')}
                    items={modules.map((item) => ({ key: item.module, label: item.label }))}
                    active={shown.module}
                    onChange={setModuleKey}
                  />
                  <p className="lq-section-note">{translate('access.matrix.hiddenHint')}</p>
                  <RoleMatrix
                    module={shown}
                    keys={new Set(keys)}
                    changed={diff.keys}
                    readOnly={readOnly}
                    onToggle={toggle}
                  />
                  <p className="lq-matrix-legend">
                    <span className="lq-legend-changed">
                      {translate('access.matrix.legend.changed')}
                    </span>{' '}
                    <span className="lq-legend-none">
                      {translate('access.matrix.legend.notApply')}
                    </span>
                  </p>
                </>
              ) : (
                <p className="lq-section-note">{translate('access.matrix.noScreens')}</p>
              )}
            </>
          ) : null}
        </section>
      </div>
      {record ? (
        <RoleSaveDialog
          open={confirm !== null}
          roleName={record.name}
          diff={diff}
          people={people}
          restricted={confirm?.restricted ?? false}
          busy={confirm?.busy ?? false}
          onConfirm={() => {
            void confirmSave();
          }}
          onCancel={keepEditing}
        />
      ) : null}
      <ConfirmDialog
        open={deactivating}
        titleKey="form.confirm.deactivateTitle"
        titleVars={{ code: record?.code ?? '' }}
        body={translate('list.deactivate.body')}
        danger
        confirmKey="access.matrix.deactivate"
        onConfirm={() => {
          void changeActive(false);
        }}
        onCancel={() => {
          setDeactivating(false);
        }}
      />
      <UnsavedChangesGuard
        open={(pending !== null || leaving) && !saving}
        record={heading || translate('access.matrix.title')}
        onStay={stay}
        onDiscard={discard}
        onSave={saveFromGuard}
      />
    </>
  );
}

function RoleList({
  roles,
  selected,
  onSelect,
}: {
  roles: readonly RoleData[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <ul className="lq-plain-list">
      {roles.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            className="lq-nav-item"
            aria-current={selected === item.id ? 'page' : undefined}
            onClick={() => {
              onSelect(item.id);
            }}
          >
            <span className="lq-grow">{item.name}</span>
            <span className="lq-sr-only"> · </span>
            <span className="lq-nav-count">{userCountLabel(item.userCount ?? 0)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
