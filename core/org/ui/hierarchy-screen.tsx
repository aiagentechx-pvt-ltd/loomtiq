import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  createUnitLevels,
  supportedIanaTimeZones,
  type CostCentreData,
  type ParentOptionLevel,
  type UnitChange,
  type UnitDetailData,
  type UnitLevel,
  type UnitNode,
  type UnitParentOption,
  type UnitParentOptions,
} from '@loomtiq/contracts';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  DateField,
  EmptyState,
  EntityDrawer,
  ErrorState,
  LoadingState,
  LookupSelect,
  StatusChip,
  TextField,
} from '@loomtiq/ui/form';
import { translate, useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import { formatPlainDate, instantToPlainDate, plainDateToInstant } from './plain-date';
import type { UnitApi } from './unit-api';

export interface HierarchyScreenProps {
  api: UnitApi;
  canSave: boolean;
  canEdit: boolean;
  /** The branch save grant. A branch is created through the branch route, so it needs its key. */
  canCreateBranch?: boolean;
  /** Today at the branch, YYYY-MM-DD. The tree and the pickers are read as of this date. */
  today: string;
  onOpenCostCentres?: () => void;
}

interface DrawerForm {
  level: ParentOptionLevel;
  parentId: string;
  code: string;
  name: string;
  activeFrom: string;
  /** Branch only. The branch route needs the site and legal fields too. */
  address: string;
  timeZone: string;
  registeredName: string;
  registrationNo: string;
  taxNo: string;
  registeredAddress: string;
}

function fieldErrors(failure: WriteFailureBody | null): Record<string, string> {
  const map: Record<string, string> = {};
  for (const item of failure?.fields ?? []) {
    map[item.field] ??= item.message;
  }
  return map;
}

function levelLabel(level: UnitLevel): string {
  return translate(`org.level.${level}`);
}

/** One line of "Changes, by effective date", worded from its kind and parameters. */
function changeText(change: UnitChange): string {
  const ref = (unit: NonNullable<UnitChange['parent']>) =>
    translate('org.change.ref', {
      level: levelLabel(unit.level),
      code: unit.code,
      name: unit.name,
    });
  switch (change.kind) {
    case 'created':
      return change.parent
        ? translate('org.change.createdUnder', { parent: ref(change.parent) })
        : translate('org.change.created');
    case 'moved':
      if (change.parent && change.previous) {
        return translate('org.change.movedFrom', {
          previous: ref(change.previous),
          parent: ref(change.parent),
        });
      }
      return change.parent
        ? translate('org.change.movedTo', { parent: ref(change.parent) })
        : translate('org.change.moved');
    case 'inactive':
      return translate('org.change.inactive');
    case 'active':
      return translate('org.change.active');
    case 'company_moved':
      return translate('org.change.companyMoved');
  }
}

/** The company at the top of a parent option's path, or the option itself when it is one. */
function companyOf(option: UnitParentOption): string {
  return option.path[0]?.id ?? option.id;
}

export function HierarchyScreen({
  api,
  canSave,
  canEdit,
  canCreateBranch = false,
  today,
  onOpenCostCentres,
}: HierarchyScreenProps) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [rows, setRows] = useState<readonly UnitNode[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<UnitDetailData | null>(null);
  const [costCentres, setCostCentres] = useState<readonly CostCentreData[] | null>([]);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [inactiveOpen, setInactiveOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .tree({ asOf: today, includeInactive })
      .then((data) => {
        if (!cancelled) {
          setRows(data.rows);
          setLoadFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, today, includeInactive, reload]);

  useEffect(() => {
    if (!selectedId) {
      return;
    }
    let cancelled = false;
    // Loaded apart, so a refused cost-centre read still shows the unit.
    api
      .detail(selectedId, today)
      .then((unit) => {
        if (!cancelled) {
          setDetail(unit);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDetail(null);
        }
      });
    api
      .costCentres(selectedId, today)
      .then((cost) => {
        if (!cancelled) {
          setCostCentres(cost);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCostCentres(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, selectedId, today, reload]);

  const needle = search.trim().toLowerCase();
  const tree = useMemo(() => buildTree(rows ?? [], needle), [rows, needle]);

  function toggle(id: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function renderNodes(parentId: string | null, depth: number) {
    const nodes = tree.children.get(parentId) ?? [];
    if (nodes.length === 0) {
      return null;
    }
    return (
      <ul
        role={depth === 0 ? 'tree' : 'group'}
        aria-label={depth === 0 ? t('org.tree.label') : undefined}
        className="lq-tree"
      >
        {nodes.map((node) => {
          const kids = tree.children.get(node.id) ?? [];
          const open = needle.length > 0 || !collapsed.has(node.id);
          return (
            <li
              key={node.id}
              role="treeitem"
              aria-level={depth + 1}
              aria-expanded={kids.length > 0 ? open : undefined}
              aria-selected={selectedId === node.id}
            >
              {kids.length > 0 ? (
                <button
                  type="button"
                  className="lq-tree-toggle"
                  aria-label={t(open ? 'org.tree.collapse' : 'org.tree.expand', {
                    name: node.name,
                  })}
                  onClick={() => {
                    toggle(node.id);
                  }}
                >
                  {open ? '▾' : '▸'}
                </button>
              ) : (
                <span className="lq-tree-toggle" aria-hidden="true" />
              )}
              <button
                type="button"
                className="lq-tree-node"
                aria-current={selectedId === node.id ? 'true' : undefined}
                onClick={() => {
                  setSelectedId(node.id);
                  setProblem(null);
                }}
              >
                <span className="lq-tree-code">{node.code}</span>{' '}
                <span className="lq-grow">{node.name}</span>{' '}
                <span className="lq-nav-count">
                  {node.active
                    ? levelLabel(node.level)
                    : node.activeFrom > today
                      ? t('org.tree.from', { date: formatPlainDate(node.activeFrom) })
                      : t('status.inactive')}
                </span>
              </button>
              {open ? renderNodes(node.id, depth + 1) : null}
            </li>
          );
        })}
      </ul>
    );
  }

  const afterWrite = useCallback((message: string, id?: string) => {
    setNotice(message);
    setProblem(null);
    if (id) {
      setSelectedId(id);
    }
    setReload((value) => value + 1);
  }, []);

  async function makeInactive(date: string | null) {
    if (!detail) {
      return;
    }
    const result = await api.setInactive(detail.id, {
      inactiveFrom: date,
      version: detail.version,
    });
    setInactiveOpen(false);
    if (!result.ok) {
      setProblem(result.failure.fields?.[0]?.message ?? result.failure.message);
      return;
    }
    afterWrite(
      date
        ? t('org.saved.inactive', { name: detail.name, date: formatPlainDate(date) })
        : t('org.saved.active', { name: detail.name }),
    );
  }

  return (
    <section aria-label={t('org.title')} className="lq-org-screen">
      {canSave ? (
        <div className="lq-heading-row">
          <span className="lq-grow" />
          <Button
            primary
            onClick={() => {
              setDrawerOpen(true);
            }}
          >
            {t('org.new')}
          </Button>
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="lq-section-note">
          {notice}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="lq-error-note">
          {problem}
        </p>
      ) : null}
      <div className="lq-split lq-split-card">
        <section aria-label={t('org.tree.label')} className="lq-tree-pane">
          <div className="lq-tree-tools">
            <TextField labelKey="org.search" name="search" value={search} onChange={setSearch} />
            <Checkbox checked={includeInactive} onChange={setIncludeInactive}>
              {t('org.showInactive')}
            </Checkbox>
          </div>
          {loadFailed ? (
            <ErrorState
              titleKey="org.error.load"
              onRetry={() => {
                setReload((value) => value + 1);
              }}
            />
          ) : rows === null ? (
            <LoadingState />
          ) : tree.visible === 0 ? (
            <EmptyState
              kind={needle ? 'no-match' : 'nothing-yet'}
              titleKey={needle ? 'org.tree.noMatch' : 'org.tree.empty'}
            />
          ) : (
            renderNodes(null, 0)
          )}
        </section>
        <section
          aria-label={detail?.name ?? t('org.detail.select')}
          className="lq-grow lq-split-detail"
        >
          {detail && detail.id === selectedId ? (
            <DetailPanel
              detail={detail}
              costCentres={costCentres}
              canEdit={canEdit}
              onMakeInactive={() => {
                setInactiveOpen(true);
              }}
              onMakeActive={() => void makeInactive(null)}
              onMove={() => {
                setMoveOpen(true);
              }}
              onOpenCostCentres={onOpenCostCentres}
            />
          ) : (
            <EmptyState kind="nothing-yet" titleKey="org.detail.select" />
          )}
        </section>
      </div>
      {drawerOpen ? (
        <NewUnitDrawer
          api={api}
          canCreateBranch={canCreateBranch}
          today={today}
          timeZone={timeZone}
          onClose={() => {
            setDrawerOpen(false);
          }}
          onCreated={(unit) => {
            setDrawerOpen(false);
            afterWrite(translate('org.saved.created', { name: unit.name }), unit.id);
          }}
        />
      ) : null}
      {detail ? (
        <InactiveDialog
          open={inactiveOpen}
          name={detail.name}
          today={today}
          timeZone={timeZone}
          onCancel={() => {
            setInactiveOpen(false);
          }}
          onConfirm={(date) => void makeInactive(date)}
        />
      ) : null}
      {detail && moveOpen ? (
        <MoveDialog
          api={api}
          detail={detail}
          today={today}
          timeZone={timeZone}
          onCancel={() => {
            setMoveOpen(false);
          }}
          onMoved={(message) => {
            setMoveOpen(false);
            afterWrite(message);
          }}
        />
      ) : null}
    </section>
  );
}

function buildTree(rows: readonly UnitNode[], needle: string) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const matches = new Set<string>();
  if (needle.length === 0) {
    for (const row of rows) {
      matches.add(row.id);
    }
  } else {
    for (const row of rows) {
      if (row.code.toLowerCase().includes(needle) || row.name.toLowerCase().includes(needle)) {
        let current: UnitNode | undefined = row;
        while (current && !matches.has(current.id)) {
          matches.add(current.id);
          current = current.parentId ? byId.get(current.parentId) : undefined;
        }
      }
    }
  }
  const children = new Map<string | null, UnitNode[]>();
  for (const row of rows) {
    if (!matches.has(row.id)) {
      continue;
    }
    const parent = row.parentId && byId.has(row.parentId) ? row.parentId : null;
    const list = children.get(parent) ?? [];
    list.push(row);
    children.set(parent, list);
  }
  for (const list of children.values()) {
    list.sort((left, right) => left.code.localeCompare(right.code, undefined, { numeric: true }));
  }
  return { children, visible: matches.size };
}

function DetailPanel({
  detail,
  costCentres,
  canEdit,
  onMakeInactive,
  onMakeActive,
  onMove,
  onOpenCostCentres,
}: {
  detail: UnitDetailData;
  /** Null when the cost centres could not be read, for example without the cost-centre key. */
  costCentres: readonly CostCentreData[] | null;
  canEdit: boolean;
  onMakeInactive: () => void;
  onMakeActive: () => void;
  onMove: () => void;
  onOpenCostCentres?: () => void;
}) {
  const t = useMessages();
  return (
    <article className="lq-unit-detail">
      <nav aria-label={t('org.detail.path')} className="lq-path">
        <ol>
          {detail.path.slice(0, -1).map((step) => (
            <li key={step.id}>{step.name}</li>
          ))}
        </ol>
      </nav>
      <header className="lq-heading-row">
        <h2>{detail.name}</h2>
        <StatusChip tone={detail.active ? 'success' : 'neutral'}>
          {detail.active ? t('status.active') : t('status.inactive')}
        </StatusChip>
        <span className="lq-grow" />
        {canEdit && detail.active ? (
          <Button onClick={onMakeInactive}>{t('org.makeInactive')}</Button>
        ) : null}
        {canEdit && !detail.active ? (
          <Button onClick={onMakeActive}>{t('org.makeActive')}</Button>
        ) : null}
        {canEdit && detail.active && detail.level !== 'company' ? (
          <Button onClick={onMove}>{t('org.move')}</Button>
        ) : null}
      </header>
      <dl className="lq-detail-list">
        <dt>{t('org.detail.level')}</dt>
        <dd>{levelLabel(detail.level)}</dd>
        <dt>{detail.level === 'branch' ? t('org.detail.branchCode') : t('org.detail.code')}</dt>
        <dd>{detail.code}</dd>
        {detail.parent ? (
          <>
            <dt>{t('org.detail.parent')}</dt>
            <dd>
              {levelLabel(detail.parent.level)} {detail.parent.code} {detail.parent.name}
            </dd>
          </>
        ) : null}
        {detail.address ? (
          <>
            <dt>{t('org.detail.address')}</dt>
            <dd>{detail.address}</dd>
          </>
        ) : null}
        <dt>{t('org.detail.activeFrom')}</dt>
        <dd>{formatPlainDate(detail.activeFrom)}</dd>
        {detail.inactiveFrom ? (
          <>
            <dt>{t('org.detail.inactiveFrom')}</dt>
            <dd>{formatPlainDate(detail.inactiveFrom)}</dd>
          </>
        ) : null}
      </dl>
      <section aria-label={t('org.costCentres')} className="lq-detail-section">
        <div className="lq-heading-row">
          <h3>{t('org.costCentres')}</h3>
          {onOpenCostCentres ? (
            <Button kind="link" onClick={onOpenCostCentres}>
              {t('org.costCentres.map')}
            </Button>
          ) : null}
        </div>
        {costCentres === null ? (
          <EmptyState kind="nothing-yet" titleKey="costCentre.error.load" />
        ) : costCentres.length === 0 ? (
          <EmptyState kind="nothing-yet" titleKey="org.costCentres.empty" />
        ) : (
          <ul className="lq-ruled-list">
            {costCentres.map((item) => (
              <li key={item.id}>
                <span className="lq-tree-code">{item.code}</span> <span>{item.description}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label={t('org.warehouses')} className="lq-detail-section">
        <h3>{t('org.warehouses')}</h3>
        <p className="lq-section-note">{t('org.warehouses.empty')}</p>
      </section>
      <section aria-label={t('org.changes')} className="lq-detail-section">
        <h3>{t('org.changes')}</h3>
        {detail.changes.length === 0 ? (
          <EmptyState kind="nothing-yet" titleKey="org.changes.empty" />
        ) : (
          <ul className="lq-ruled-list lq-history">
            {detail.changes.map((change) => (
              <li key={`${change.effectiveOn}-${change.recordedAt}`}>
                <span className="lq-history-date">{formatPlainDate(change.effectiveOn)}</span>{' '}
                <span className="lq-history-body">
                  <span>{changeText(change)}</span>{' '}
                  {change.reason ? (
                    <span className="lq-section-note">
                      {t('org.change.reason', { reason: change.reason })}
                    </span>
                  ) : null}{' '}
                  <span className="lq-section-note">{change.by}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}

function NewUnitDrawer({
  api,
  canCreateBranch,
  today,
  timeZone,
  onClose,
  onCreated,
}: {
  api: UnitApi;
  canCreateBranch: boolean;
  today: string;
  timeZone: string;
  onClose: () => void;
  onCreated: (unit: { id: string; name: string }) => void;
}) {
  const t = useMessages();
  const levels: readonly ParentOptionLevel[] = canCreateBranch
    ? [...createUnitLevels, 'branch']
    : createUnitLevels;
  const zones = useMemo(
    () => [...supportedIanaTimeZones()].sort((left, right) => left.localeCompare(right)),
    [],
  );
  const [form, setForm] = useState<DrawerForm>({
    level: canCreateBranch ? 'branch' : 'division',
    parentId: '',
    code: '',
    name: '',
    activeFrom: today,
    address: '',
    timeZone,
    registeredName: '',
    registrationNo: '',
    taxNo: '',
    registeredAddress: '',
  });
  const [options, setOptions] = useState<UnitParentOptions | null>(null);
  const [failure, setFailure] = useState<WriteFailureBody | null>(null);
  const errors = fieldErrors(failure);
  const branch = form.level === 'branch';

  useEffect(() => {
    let cancelled = false;
    setOptions(null);
    api
      .parentOptions(form.level, today)
      .then((data) => {
        if (!cancelled) {
          setOptions(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOptions({ level: form.level, parentLevel: 'company', rows: [], nextPageToken: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, form.level, today]);

  const picked = options?.rows.find((row) => row.id === form.parentId);
  const parentLevelName = options ? levelLabel(options.parentLevel).toLowerCase() : '';
  const hint = picked
    ? t('org.parent.hint', {
        path: [...picked.path.map((step) => step.name), picked.name].join(' › '),
        level: parentLevelName,
      })
    : '';

  async function submit(event: FormEvent) {
    event.preventDefault();
    const common = { code: form.code.trim(), name: form.name.trim(), activeFrom: form.activeFrom };
    if (branch) {
      // The branch route keeps the branch keys, code rules and site fields. The zone picks the company.
      const result = await api.createBranch({
        ...common,
        companyId: picked ? companyOf(picked) : '',
        parentUnitId: form.parentId || null,
        address: form.address,
        latitude: null,
        longitude: null,
        timeZone: form.timeZone,
        registeredName: form.registeredName,
        registrationNo: form.registrationNo,
        taxNo: form.taxNo,
        registeredAddress: form.registeredAddress,
      });
      if (result.ok) {
        onCreated(result.data);
        return;
      }
      setFailure(result.failure);
      return;
    }
    const result = await api.create({ ...common, level: form.level, parentId: form.parentId });
    if (result.ok) {
      onCreated(result.data);
      return;
    }
    setFailure(result.failure);
  }

  const parentError = errors.parentId ?? errors.parentUnitId ?? errors.companyId;
  const shownFields = new Set([
    'parentId',
    'parentUnitId',
    'companyId',
    'code',
    'name',
    'activeFrom',
    ...(branch
      ? ['address', 'timeZone', 'registeredName', 'registrationNo', 'taxNo', 'registeredAddress']
      : []),
  ]);
  const otherErrors = Object.entries(errors).filter(([field]) => !shownFields.has(field));
  const branchText = (
    name: 'address' | 'registeredName' | 'registrationNo' | 'taxNo' | 'registeredAddress',
    labelKey:
      | 'org.field.address'
      | 'branch.field.registeredName'
      | 'branch.field.registrationNo'
      | 'branch.field.taxNo'
      | 'branch.field.registeredAddress',
    multiline = false,
  ) => (
    <TextField
      id={`org-unit-${name}`}
      name={name}
      labelKey={labelKey}
      required
      multiline={multiline}
      value={form[name]}
      error={errors[name]}
      onChange={(value) => {
        setForm({ ...form, [name]: value });
      }}
    />
  );

  return (
    <EntityDrawer
      open
      mode="create"
      width={480}
      titleKey="org.drawer.title"
      primaryKey="org.drawer.create"
      formId="org-unit-form"
      onClose={onClose}
    >
      <form id="org-unit-form" noValidate onSubmit={(event) => void submit(event)}>
        <LookupSelect
          id="org-unit-level"
          name="level"
          labelKey="org.field.level"
          required
          value={form.level}
          options={levels.map((level) => ({ value: level, label: levelLabel(level) }))}
          onChange={(value) => {
            const level = levels.find((item) => item === value);
            if (level) {
              setForm({ ...form, level, parentId: '' });
              setFailure(null);
            }
          }}
        />
        <LookupSelect
          id="org-unit-parent"
          name="parentId"
          labelKey="org.field.parent"
          required
          loading={options === null}
          value={form.parentId}
          options={(options?.rows ?? []).map((row) => ({
            value: row.id,
            label: `${row.code} · ${row.name}`,
          }))}
          error={parentError}
          onChange={(value) => {
            setForm({ ...form, parentId: value });
          }}
        />
        {options && options.rows.length === 0 ? (
          <p>{t('org.parent.empty', { level: parentLevelName })}</p>
        ) : null}
        {hint ? <p>{hint}</p> : null}
        <TextField
          id="org-unit-code"
          name="code"
          labelKey="org.field.code"
          required
          value={form.code}
          error={errors.code}
          onChange={(value) => {
            setForm({ ...form, code: value });
          }}
        />
        <TextField
          id="org-unit-name"
          name="name"
          labelKey="org.field.name"
          required
          value={form.name}
          error={errors.name}
          onChange={(value) => {
            setForm({ ...form, name: value });
          }}
        />
        {branch ? (
          <>
            {branchText('address', 'org.field.address', true)}
            <LookupSelect
              id="org-unit-timeZone"
              name="timeZone"
              labelKey="branch.field.timeZone"
              required
              value={form.timeZone}
              options={zones.map((zone) => ({ value: zone, label: zone }))}
              error={errors.timeZone}
              onChange={(value) => {
                setForm({ ...form, timeZone: value });
              }}
            />
            {branchText('registeredName', 'branch.field.registeredName')}
            {branchText('registrationNo', 'branch.field.registrationNo')}
            {branchText('taxNo', 'branch.field.taxNo')}
            {branchText('registeredAddress', 'branch.field.registeredAddress', true)}
          </>
        ) : null}
        <DateField
          labelKey="org.field.activeFrom"
          name="activeFrom"
          value={plainDateToInstant(form.activeFrom, timeZone)}
          onChange={(utc) => {
            if (utc) {
              setForm({ ...form, activeFrom: instantToPlainDate(utc, timeZone) });
            }
          }}
        />
        {errors.activeFrom ? <p role="alert">{errors.activeFrom}</p> : null}
        {otherErrors.map(([field, message]) => (
          <p key={field} role="alert">
            {message}
          </p>
        ))}
        {failure && Object.keys(errors).length === 0 ? <p role="alert">{failure.message}</p> : null}
      </form>
    </EntityDrawer>
  );
}

function InactiveDialog({
  open,
  name,
  today,
  timeZone,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  name: string;
  today: string;
  timeZone: string;
  onCancel: () => void;
  onConfirm: (date: string) => void;
}) {
  const t = useMessages();
  const [date, setDate] = useState(today);
  const shown = formatPlainDate(date);
  return (
    <ConfirmDialog
      open={open}
      titleKey="org.inactive.title"
      titleVars={{ name }}
      body={t('org.inactive.body')}
      confirmKey="org.inactive.confirm"
      confirmVars={{ date: shown }}
      cancelKey="org.inactive.keep"
      onConfirm={() => {
        onConfirm(date);
      }}
      onCancel={onCancel}
    >
      <DateField
        labelKey="org.inactive.date"
        name="inactiveFrom"
        value={plainDateToInstant(date, timeZone)}
        onChange={(utc) => {
          if (utc) {
            setDate(instantToPlainDate(utc, timeZone));
          }
        }}
      />
      <p>{t('org.inactive.reports', { date: shown })}</p>
    </ConfirmDialog>
  );
}

/**
 * Move a unit under a new parent from an effective date, through the unit move route. Only
 * active parents one level up in the same company are offered: a branch changes company
 * through its own Move to another company.
 */
function MoveDialog({
  api,
  detail,
  today,
  timeZone,
  onCancel,
  onMoved,
}: {
  api: UnitApi;
  detail: UnitDetailData;
  today: string;
  timeZone: string;
  onCancel: () => void;
  onMoved: (message: string) => void;
}) {
  const t = useMessages();
  const [date, setDate] = useState(today);
  const [parentId, setParentId] = useState('');
  const [reason, setReason] = useState('');
  const [options, setOptions] = useState<UnitParentOptions | null>(null);
  const [failure, setFailure] = useState<WriteFailureBody | null>(null);
  const errors = fieldErrors(failure);
  const level = detail.level === 'company' ? null : detail.level;
  const company = detail.path[0]?.id;

  useEffect(() => {
    if (!level) {
      return;
    }
    let cancelled = false;
    setOptions(null);
    api
      .parentOptions(level, date)
      .then((data) => {
        if (!cancelled) {
          setOptions(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOptions({ level, parentLevel: 'company', rows: [], nextPageToken: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, level, date]);

  const rows = (options?.rows ?? []).filter(
    (row) => row.id !== detail.parent?.id && companyOf(row) === company,
  );
  const picked = rows.find((row) => row.id === parentId);
  const shown = formatPlainDate(date);

  async function confirm() {
    if (!picked) {
      return;
    }
    const result = await api.move(detail.id, {
      parentId: picked.id,
      effectiveFrom: date,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
      version: detail.version,
    });
    if (!result.ok) {
      setFailure(result.failure);
      return;
    }
    onMoved(
      translate('org.saved.moved', {
        name: detail.name,
        parent: translate('org.change.ref', {
          level: levelLabel(picked.level),
          code: picked.code,
          name: picked.name,
        }),
        date: shown,
      }),
    );
  }

  return (
    <ConfirmDialog
      open
      titleKey="org.move.title"
      titleVars={{ name: detail.name }}
      body={t('org.move.body')}
      confirmKey="org.move.confirm"
      confirmVars={{ date: shown }}
      confirmDisabled={!picked}
      onConfirm={() => void confirm()}
      onCancel={onCancel}
    >
      <LookupSelect
        id="org-move-parent"
        name="parentId"
        labelKey="org.move.parent"
        required
        loading={options === null}
        value={parentId}
        options={rows.map((row) => ({ value: row.id, label: `${row.code} · ${row.name}` }))}
        error={errors.parentId}
        onChange={(value) => {
          setParentId(value);
          setFailure(null);
        }}
      />
      {options && rows.length === 0 ? (
        <p>
          {t('org.move.none', {
            level: levelLabel(options.parentLevel).toLowerCase(),
          })}
        </p>
      ) : null}
      <DateField
        labelKey="org.move.date"
        name="effectiveFrom"
        value={plainDateToInstant(date, timeZone)}
        onChange={(utc) => {
          if (utc) {
            setDate(instantToPlainDate(utc, timeZone));
            setParentId('');
            setFailure(null);
          }
        }}
      />
      {errors.effectiveFrom ? <p role="alert">{errors.effectiveFrom}</p> : null}
      <TextField
        id="org-move-reason"
        name="reason"
        labelKey="org.move.reason"
        optional
        value={reason}
        error={errors.reason}
        onChange={setReason}
      />
      {failure && !errors.parentId && !errors.effectiveFrom && !errors.reason ? (
        <p role="alert">{failure.fields?.[0]?.message ?? failure.message}</p>
      ) : null}
    </ConfirmDialog>
  );
}
