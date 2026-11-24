import { useState } from 'react';
import type { ColDef } from 'ag-grid-community';
import type { BranchData, BranchCompanyOption } from '@loomtiq/contracts';
import { EmptyState, LookupSelect } from '@loomtiq/ui/form';
import { ListPage, type ListRequest, type ListRowMenuItem } from '@loomtiq/ui/grid';
import { translate, useMessages } from '@loomtiq/ui/shell';
import type { BranchApi, BranchListRequest } from './branch-api';

const SORT_FIELDS = ['code', 'name', 'company', 'timeZone', 'registeredName'] as const;

type SortField = (typeof SORT_FIELDS)[number];

export interface BranchListProps {
  api: BranchApi;
  /** Holds `master-data.branch.save`. */
  canSave: boolean;
  /** Holds `master-data.branch.edit`: status changes and moves. */
  canEdit: boolean;
  /** Corporate must choose a company before the list is requested. */
  requireCompany: boolean;
  companyId: string | null;
  companyOptions: readonly BranchCompanyOption[];
  onCompanyChange: (companyId: string) => void;
  notice?: string | null;
  onCreate?: () => void;
  onEdit: (code: string) => void;
}

function sortField(field: string): SortField {
  const match = SORT_FIELDS.find((item) => item === field);
  return match ?? 'code';
}

function column(definition: ColDef<BranchData>): ColDef<BranchData> {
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

const columns: ColDef<BranchData>[] = [
  column({
    colId: 'code',
    field: 'code',
    headerName: translate('branch.field.code'),
    type: 'code',
    sort: 'asc',
  }),
  column({
    colId: 'name',
    field: 'name',
    headerName: translate('branch.field.name'),
  }),
  column({
    colId: 'company',
    headerName: translate('branch.column.company'),
    valueGetter: (params) => params.data?.companyName ?? '',
  }),
  column({
    colId: 'timeZone',
    field: 'timeZone',
    headerName: translate('branch.column.timeZone'),
  }),
  column({
    colId: 'registeredName',
    field: 'registeredName',
    headerName: translate('branch.column.registeredName'),
    flex: 1.4,
  }),
];

export function BranchList({
  api,
  canSave,
  canEdit,
  requireCompany,
  companyId,
  companyOptions,
  onCompanyChange,
  notice,
  onCreate,
  onEdit,
}: BranchListProps) {
  const t = useMessages();
  const waitingForCompany = requireCompany && !companyId;
  const [reload, setReload] = useState(0);
  const moveItems = (row: BranchData): readonly ListRowMenuItem<BranchData>[] =>
    canEdit
      ? [
          {
            key: 'move',
            label: t('branch.move.action'),
            onClick: () => {
              onEdit(row.code);
            },
          },
        ]
      : [];

  async function changeStatus(rows: BranchData[], active: boolean) {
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
    const query: BranchListRequest = {
      status: request.status,
      search: request.search,
      page: request.page,
      pageSize: request.pageSize,
      sortField: sortField(request.sortField),
      sortDirection: request.sortDirection,
      ...(companyId ? { companyId } : {}),
    };
    return Promise.resolve(api.list(query));
  }

  return (
    <>
      {requireCompany ? (
        <div className="lq-page-filter">
          <LookupSelect
            id="branch-company"
            name="companyId"
            labelKey="branch.field.company"
            required
            value={companyId ?? ''}
            options={companyOptions.map((item) => ({
              value: item.id,
              label: `${item.code} · ${item.name}`,
            }))}
            onChange={onCompanyChange}
          />
        </div>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
      {waitingForCompany ? (
        <section aria-label={t('branch.title')}>
          <EmptyState kind="nothing-yet" titleKey="branch.list.selectCompany" />
        </section>
      ) : (
        <ListPage<BranchData>
          titleKey="branch.title"
          entityKey="list.entity.branches"
          recordKey="list.entity.branch"
          showHeader={false}
          columns={columns}
          actions={{ view: true, create: canSave, update: true, deactivate: canEdit }}
          showSelection={canEdit}
          strictEmptyFirst
          reloadToken={reload}
          requestKey={companyId ?? ''}
          codeOf={(row) => row.code}
          load={load}
          rowMenuItems={canEdit ? moveItems : undefined}
          showWhereUsed={false}
          onCreate={canSave ? onCreate : undefined}
          onEdit={(row) => {
            onEdit(row.code);
          }}
          onDeactivate={(rows) => changeStatus(rows, false)}
          onReactivate={(rows) => changeStatus(rows, true)}
        />
      )}
    </>
  );
}
