import { useMemo, useState } from 'react';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import type { EmployeeData, EmployeeOptions, FnfStatus } from '@loomtiq/contracts';
import { Select } from '@loomtiq/ui/form';
import { ListPage, type ListRequest, type ListRowMenuItem } from '@loomtiq/ui/grid';
import { translate, useMessages } from '@loomtiq/ui/shell';
import { AccessRequestDialog } from './access-request-dialog';
import { AccessChip, EmployeeStatusChip, FnfChip } from './chips';
import type { EmployeeApi, EmployeeListRequest } from './employee-api';
import { StatusDialog } from './status-dialog';

const SORT_FIELDS = ['code', 'fullName', 'designation'] as const;

type SortField = (typeof SORT_FIELDS)[number];

const ALL = 'all';

export interface EmployeeListCan {
  create: boolean;
  edit: boolean;
  status: boolean;
  separationView: boolean;
}

export interface EmployeeListProps {
  api: EmployeeApi;
  options: EmployeeOptions;
  can: EmployeeListCan;
  notice?: string | null;
  /** Bump to reload, for example after the drawer saved. */
  reloadToken?: number;
  onCreate?: () => void;
  onOpen: (code: string) => void;
  /** An action in the list changed an employee. */
  onChanged?: (record: EmployeeData) => void;
}

function sortField(field: string): SortField {
  return SORT_FIELDS.find((item) => item === field) ?? 'code';
}

function column(definition: ColDef<EmployeeData>): ColDef<EmployeeData> {
  return {
    sortable: false,
    filter: false,
    suppressHeaderMenuButton: true,
    suppressHeaderFilterButton: true,
    flex: 1,
    minWidth: 120,
    ...definition,
  };
}

function StatusCell({ data }: ICellRendererParams<EmployeeData>) {
  return data ? <EmployeeStatusChip status={data.status} /> : null;
}

function FnfCell({ data }: ICellRendererParams<EmployeeData>) {
  return data ? <FnfChip separation={data.separation} /> : null;
}

function AccessCell({ data }: ICellRendererParams<EmployeeData>) {
  return data ? <AccessChip request={data.accessRequest} /> : null;
}

export function EmployeeList({
  api,
  options,
  can,
  notice,
  reloadToken = 0,
  onCreate,
  onOpen,
  onChanged,
}: EmployeeListProps) {
  const t = useMessages();
  const [reload, setReload] = useState(0);
  const [fnf, setFnf] = useState<FnfStatus | typeof ALL>(ALL);
  const [access, setAccess] = useState<'requested' | 'notRequested' | typeof ALL>(ALL);
  const [company, setCompany] = useState<string>(ALL);
  const [branch, setBranch] = useState<string>(ALL);
  const [statusFor, setStatusFor] = useState<EmployeeData | null>(null);
  const [accessFor, setAccessFor] = useState<EmployeeData | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const branchChoices = useMemo(
    () => options.branches.filter((item) => company === ALL || item.companyId === company),
    [options.branches, company],
  );
  const filtersActive = company !== ALL || branch !== ALL || fnf !== ALL || access !== ALL;

  const branchName = useMemo(
    () => new Map(options.branches.map((item) => [item.id, `${item.code} · ${item.name}`])),
    [options.branches],
  );

  const columns: ColDef<EmployeeData>[] = useMemo(
    () => [
      column({
        colId: 'code',
        field: 'code',
        headerName: translate('workforce.employee.field.code'),
        type: 'code',
        sortable: true,
        sort: 'asc',
        sortingOrder: ['asc', 'desc'],
      }),
      column({
        colId: 'fullName',
        field: 'fullName',
        headerName: translate('workforce.employee.field.fullName'),
        sortable: true,
        sortingOrder: ['asc', 'desc'],
        flex: 1.4,
      }),
      column({
        colId: 'designation',
        field: 'designation',
        headerName: translate('workforce.employee.field.designation'),
        sortable: true,
        sortingOrder: ['asc', 'desc'],
      }),
      column({
        colId: 'homeBranch',
        headerName: translate('workforce.employee.column.branch'),
        valueGetter: (params) =>
          params.data ? (branchName.get(params.data.homeBranchId) ?? '') : '',
      }),
      column({
        colId: 'status',
        headerName: translate('workforce.employee.field.status'),
        cellRenderer: StatusCell,
        maxWidth: 140,
      }),
      column({
        colId: 'fnf',
        headerName: translate('workforce.employee.column.fnf'),
        cellRenderer: FnfCell,
        maxWidth: 160,
      }),
      column({
        colId: 'access',
        headerName: translate('workforce.employee.column.access'),
        cellRenderer: AccessCell,
        maxWidth: 170,
      }),
    ],
    [branchName],
  );

  const rowMenu = (row: EmployeeData): readonly ListRowMenuItem<EmployeeData>[] => {
    const items: ListRowMenuItem<EmployeeData>[] = [];
    if (can.status) {
      items.push({
        key: 'status',
        label: t(row.status === 'active' ? 'workforce.action.makeInactive' : 'workforce.action.makeActive'),
        onClick: () => {
          setStatusFor(row);
        },
      });
    }
    if (can.edit && row.status === 'active' && row.accessRequest?.state !== 'open') {
      items.push({
        key: 'access',
        label: t('workforce.action.requestAccess'),
        onClick: () => {
          setAccessFor(row);
        },
      });
    }
    if (can.separationView) {
      items.push({
        key: 'separation',
        label: t('workforce.action.separation'),
        onClick: () => {
          onOpen(row.code);
        },
      });
    }
    return items;
  };

  function load(request: ListRequest) {
    const query: EmployeeListRequest = {
      status: request.status,
      search: request.search,
      page: request.page,
      pageSize: request.pageSize,
      sortField: sortField(request.sortField),
      sortDirection: request.sortDirection,
      ...(fnf === ALL ? {} : { fnfStatus: fnf }),
      ...(access === ALL ? {} : { accessRequested: access === 'requested' }),
      ...(company === ALL ? {} : { companyId: company }),
      ...(branch === ALL ? {} : { homeBranchId: branch }),
    };
    return Promise.resolve(api.list(query));
  }

  function chooseCompany(next: string) {
    setCompany(next);
    const kept = options.branches.some(
      (item) => item.id === branch && (next === ALL || item.companyId === next),
    );
    if (!kept) {
      setBranch(ALL);
    }
  }

  function clearFilters() {
    setCompany(ALL);
    setBranch(ALL);
    setFnf(ALL);
    setAccess(ALL);
  }

  function done(updated: EmployeeData, text: string) {
    setStatusFor(null);
    setAccessFor(null);
    setMessage(text);
    setReload((value) => value + 1);
    onChanged?.(updated);
  }

  const filters = (
    <>
      <label className="lq-filter-field">
        <span className="lq-filter-label">{t('workforce.filter.company')}</span>
        <Select
          variant="filled"
          aria-label={t('workforce.filter.company')}
          value={company}
          options={[
            { value: ALL, label: t('workforce.filter.company.all') },
            ...options.companies.map((item) => ({
              value: item.id,
              label: `${item.code} · ${item.name}`,
            })),
          ]}
          onChange={chooseCompany}
        />
      </label>
      <label className="lq-filter-field">
        <span className="lq-filter-label">{t('workforce.filter.branch')}</span>
        <Select
          variant="filled"
          aria-label={t('workforce.filter.branch')}
          value={branch}
          options={[
            { value: ALL, label: t('workforce.filter.branch.all') },
            ...branchChoices.map((item) => ({
              value: item.id,
              label: `${item.code} · ${item.name}`,
            })),
          ]}
          onChange={setBranch}
        />
      </label>
      <label className="lq-filter-field">
        <span className="lq-filter-label">{t('workforce.filter.fnf')}</span>
        <Select
          variant="filled"
          aria-label={t('workforce.filter.fnf')}
          value={fnf}
          options={[
            { value: ALL, label: t('workforce.filter.fnf.all') },
            { value: 'pending', label: t('workforce.chip.fnf.pending') },
            { value: 'settled', label: t('workforce.chip.fnf.settled') },
            { value: 'not_applicable', label: t('workforce.chip.fnf.notApplicable') },
          ]}
          onChange={setFnf}
        />
      </label>
      <label className="lq-filter-field">
        <span className="lq-filter-label">{t('workforce.filter.access')}</span>
        <Select
          variant="filled"
          aria-label={t('workforce.filter.access')}
          value={access}
          options={[
            { value: ALL, label: t('workforce.filter.access.all') },
            { value: 'requested', label: t('workforce.filter.access.requested') },
            { value: 'notRequested', label: t('workforce.filter.access.notRequested') },
          ]}
          onChange={setAccess}
        />
      </label>
    </>
  );

  return (
    <>
      {notice ? <p role="status">{notice}</p> : null}
      {message ? <p role="status">{message}</p> : null}
      <ListPage<EmployeeData>
        titleKey="workforce.employee.title"
        entityKey="list.entity.employees"
        recordKey="list.entity.employee"
        showHeader={false}
        columns={columns}
        actions={{ view: true, create: can.create, update: can.edit, deactivate: false }}
        showSelection={false}
        strictEmptyFirst
        reloadToken={reload + reloadToken}
        requestKey={`${company}|${branch}|${fnf}|${access}`}
        filters={filters}
        filtersActive={filtersActive}
        onClearFilters={clearFilters}
        searchPlaceholderKey="workforce.search.placeholder"
        codeOf={(row) => row.code}
        load={load}
        rowMenuItems={rowMenu}
        showWhereUsed={false}
        onCreate={can.create ? onCreate : undefined}
        onEdit={(row) => {
          onOpen(row.code);
        }}
      />
      <StatusDialog
        api={api}
        employee={statusFor}
        onDone={(updated) => {
          done(
            updated,
            t(updated.status === 'inactive' ? 'workforce.status.inactive.done' : 'workforce.status.active.done', {
              name: updated.fullName,
            }),
          );
        }}
        onCancel={() => {
          setStatusFor(null);
        }}
      />
      <AccessRequestDialog
        api={api}
        employee={accessFor}
        onDone={(updated) => {
          done(updated, t('workforce.access.requested.done', { name: updated.fullName }));
        }}
        onCancel={() => {
          setAccessFor(null);
        }}
      />
    </>
  );
}
