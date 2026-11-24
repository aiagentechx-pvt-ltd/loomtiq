import { useState } from 'react';
import type { ColDef } from 'ag-grid-community';
import type { CompanyData, CompanyWhereUsedItem } from '@loomtiq/contracts';
import { ListPage, type ListRequest, type StatusChangePlan } from '@loomtiq/ui/grid';
import { translate, useMessages } from '@loomtiq/ui/shell';
import type { CompanyApi, CompanyListRequest } from './company-api';

const SORT_FIELDS = ['code', 'name', 'registeredName', 'activeBranches', 'activeWarehouses'] as const;

type SortField = (typeof SORT_FIELDS)[number];

export interface CompanyListProps {
  api: CompanyApi;
  /** Holds `master-data.company.save`. */
  canSave: boolean;
  /** Holds `master-data.company.edit`: edits and status changes. */
  canEdit: boolean;
  organisationName: string;
  onCreate?: () => void;
  onEdit: (code: string) => void;
}

function sortField(field: string): SortField {
  const match = SORT_FIELDS.find((item) => item === field);
  return match ?? 'code';
}

function column(definition: ColDef<CompanyData>): ColDef<CompanyData> {
  return {
    sortable: true,
    filter: false,
    suppressHeaderMenuButton: true,
    suppressHeaderFilterButton: true,
    sortingOrder: ['asc', 'desc'],
    flex: 1,
    minWidth: 120,
    ...definition,
  };
}

const columns: ColDef<CompanyData>[] = [
  column({
    colId: 'code',
    field: 'code',
    headerName: translate('company.field.code'),
    type: 'code',
    sort: 'asc',
  }),
  column({
    colId: 'name',
    field: 'name',
    headerName: translate('company.field.name'),
  }),
  column({
    colId: 'registeredName',
    field: 'registeredName',
    headerName: translate('company.column.registeredName'),
    flex: 1.4,
  }),
  column({
    colId: 'activeBranches',
    headerName: translate('company.column.activeBranches'),
    type: 'number',
    valueGetter: (params) => params.data?.activeBranchCount ?? 0,
  }),
  column({
    colId: 'activeWarehouses',
    headerName: translate('company.column.activeWarehouses'),
    type: 'number',
    valueGetter: (params) => params.data?.activeWarehouseCount ?? 0,
  }),
];

export function CompanyList({
  api,
  canSave,
  canEdit,
  organisationName,
  onCreate,
  onEdit,
}: CompanyListProps) {
  const t = useMessages();
  const [reload, setReload] = useState(0);

  function labelOf(item: CompanyWhereUsedItem): string {
    return t('company.whereUsed.branch', { code: item.code, name: item.name });
  }

  async function prepareStatusChange(
    target: CompanyData[],
    mode: 'deactivate' | 'reactivate',
  ): Promise<StatusChangePlan<CompanyData>> {
    if (mode === 'reactivate') {
      return {
        rows: target,
        whereUsed: [{ key: 'slot', label: t('form.whereUsed.empty') }],
      };
    }
    const checks = await Promise.all(target.map((row) => Promise.resolve(api.whereUsed(row.code))));
    const blocked = target.filter((_, index) => checks[index]?.blocked);
    const allowed = target.filter((_, index) => !checks[index]?.blocked);
    const lines = checks
      .flatMap((check) => check?.items ?? [])
      .map((item) => ({
        key: item.key,
        label: labelOf(item),
      }));
    const whereUsed =
      lines.length > 0 ? lines : [{ key: 'slot', label: t('form.whereUsed.empty') }];
    if (allowed.length === 0) {
      return {
        rows: [],
        blockedMessage: blocked
          .map((row) => t('company.deactivate.blocked', { name: row.name }))
          .join(' '),
        whereUsed,
      };
    }
    return {
      rows: allowed,
      whereUsed,
      notice:
        blocked.length > 0
          ? t('company.bulk.leftOff', { names: blocked.map((row) => row.name).join(', ') })
          : undefined,
    };
  }

  async function changeStatus(rows: CompanyData[], active: boolean) {
    for (const row of rows) {
      const result = await Promise.resolve(
        api.setStatus(row.code, { version: row.version, active }),
      );
      if (!result.ok) {
        throw new Error(result.failure.message);
      }
    }
    setReload((value) => value + 1);
  }

  function load(request: ListRequest) {
    const query: CompanyListRequest = {
      status: request.status,
      search: request.search,
      page: request.page,
      pageSize: request.pageSize,
      sortField: sortField(request.sortField),
      sortDirection: request.sortDirection,
    };
    return Promise.resolve(api.list(query));
  }

  return (
    <ListPage<CompanyData>
      titleKey="company.title"
      entityKey="list.entity.companies"
      recordKey="list.entity.company"
      scopeNote={t('page.scopeNote', {
        organisation: organisationName || t('shell.scope.organisation'),
      })}
      showHeader={false}
      columns={columns}
      actions={{ view: true, create: canSave, update: true, deactivate: canEdit }}
      showSelection={canEdit}
      strictEmptyFirst
      reloadToken={reload}
      codeOf={(row) => row.code}
      load={load}
      onCreate={canSave ? onCreate : undefined}
      onEdit={(row) => {
        onEdit(row.code);
      }}
      onDeactivate={(rows) => changeStatus(rows, false)}
      onReactivate={(rows) => changeStatus(rows, true)}
      prepareStatusChange={prepareStatusChange}
      whereUsed={async (rows) => {
        const row = rows[0];
        if (!row) {
          return [];
        }
        const used = await Promise.resolve(api.whereUsed(row.code));
        return used.items.map((item) => ({ key: item.key, label: labelOf(item) }));
      }}
    />
  );
}
