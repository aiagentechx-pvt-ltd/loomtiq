import { useMemo, useState } from 'react';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import type { ItemDefinitions, ItemListRow } from '@loomtiq/contracts';
import { Checkbox, Select, textOrDash } from '@loomtiq/ui/form';
import { ListPage } from '@loomtiq/ui/grid';
import { Button, translate, useMessages } from '@loomtiq/ui/shell';
import type { ItemApi } from './item-api';
import { ItemStatusChips } from './item-chips';
import { useItemPages } from './use-item-pages';

const ALL = 'all';

/** A unit of the tenant's catalogue. */
export interface ItemUnit {
  readonly id: string;
  readonly code: string;
}

export interface ItemListProps {
  api: ItemApi;
  units: readonly ItemUnit[];
  /** Holds `master-data.item.save`. */
  canSave: boolean;
  /** Holds `master-data.item.edit`. */
  canEdit: boolean;
  notice?: string | null;
  /** Bump to reload, for example after a save. */
  reloadToken?: number;
  onCreate: () => void;
  onOpen: (itemId: string) => void;
}

/** The item master list. The page supplies the units and opens the form. */
export function ItemList({
  api,
  units,
  canSave,
  canEdit,
  notice,
  reloadToken = 0,
  onCreate,
  onOpen,
}: ItemListProps) {
  const [itemClass, setItemClass] = useState<string>(ALL);
  const [incomplete, setIncomplete] = useState(false);
  const { definitions, load } = useItemPages(api, {
    itemClass: itemClass === ALL ? null : itemClass,
    incomplete,
  });
  const classes = definitions?.classes ?? [];
  const columns = useMemo(() => itemColumns(definitions, units), [definitions, units]);

  return (
    <>
      {notice ? <p role="status">{notice}</p> : null}
      <ListPage<ItemListRow>
        titleKey="item.title"
        entityKey="list.entity.items"
        recordKey="list.entity.item"
        showHeader={false}
        columns={columns}
        actions={{ view: true, create: canSave, update: canEdit, deactivate: false }}
        showSelection={false}
        strictEmptyFirst
        reloadToken={reloadToken}
        requestKey={`${itemClass}|${String(incomplete)}`}
        filters={
          // Without classes nothing can be incomplete.
          classes.length === 0 ? null : (
            <ItemFilters
              classes={classes}
              itemClass={itemClass}
              incomplete={incomplete}
              onClassChange={setItemClass}
              onIncompleteChange={setIncomplete}
            />
          )
        }
        filtersActive={itemClass !== ALL || incomplete}
        onClearFilters={() => {
          setItemClass(ALL);
          setIncomplete(false);
        }}
        searchPlaceholderKey="item.search.placeholder"
        codeOf={(row) => row.code}
        load={load}
        showWhereUsed={false}
        onCreate={canSave ? onCreate : undefined}
        onEdit={(row) => {
          onOpen(row.id);
        }}
      />
    </>
  );
}

interface ItemFiltersProps {
  classes: ItemDefinitions['classes'];
  /** A class code, or `ALL`. */
  itemClass: string;
  incomplete: boolean;
  onClassChange: (itemClass: string) => void;
  onIncompleteChange: (incomplete: boolean) => void;
}

function ItemFilters({
  classes,
  itemClass,
  incomplete,
  onClassChange,
  onIncompleteChange,
}: ItemFiltersProps) {
  const t = useMessages();
  return (
    <>
      <label className="lq-filter-field">
        <span className="lq-filter-label">{t('item.filter.class')}</span>
        <Select
          variant="filled"
          aria-label={t('item.filter.class')}
          value={itemClass}
          options={[
            { value: ALL, label: t('item.filter.class.all') },
            ...classes.map(({ code, label }) => ({ value: code, label })),
          ]}
          onChange={onClassChange}
        />
      </label>
      <Checkbox checked={incomplete} onChange={onIncompleteChange}>
        {t('item.filter.incomplete')}
      </Checkbox>
    </>
  );
}

export interface ItemListActionsProps {
  /** Holds `master-data.item.save`. */
  canSave: boolean;
  onCreate: () => void;
  onImport: () => void;
}

/** New item and Import items, for the header of the page that shows the list. */
export function ItemListActions({ canSave, onCreate, onImport }: ItemListActionsProps) {
  const t = useMessages();
  if (!canSave) {
    return null;
  }
  return (
    <>
      <Button onClick={onImport}>{t('item.import')}</Button>
      <Button primary onClick={onCreate}>
        {t('item.new')}
      </Button>
    </>
  );
}

function itemColumns(
  definitions: ItemDefinitions | null,
  units: readonly ItemUnit[],
): ColDef<ItemListRow>[] {
  const classes = definitions?.classes ?? [];
  const labelByClass = new Map(classes.map(({ code, label }) => [code, label]));
  const codeByUnitId = new Map(units.map(({ id, code }) => [id, code]));
  return [
    column({
      colId: 'code',
      field: 'code',
      headerName: translate('item.col.code'),
      type: 'code',
    }),
    column({ colId: 'name', field: 'name', headerName: translate('item.col.name'), flex: 1.6 }),
    ...(classes.length === 0
      ? []
      : [
          column({
            colId: 'class',
            headerName: translate('item.col.class'),
            // A class the pack no longer lists has no words, so its code is shown.
            valueGetter: ({ data: row }) =>
              textOrDash(row?.itemClass && (labelByClass.get(row.itemClass) ?? row.itemClass)),
          }),
        ]),
    column({
      colId: 'unit',
      headerName: translate('item.col.unit'),
      valueGetter: ({ data: row }) => textOrDash(row && codeByUnitId.get(row.baseUnitId)),
      maxWidth: 140,
    }),
    column({
      colId: 'status',
      headerName: translate('item.col.status'),
      cellRenderer: StatusCell,
      minWidth: 200,
    }),
  ];
}

/** The server orders by code only, so no header offers a sort. */
function column(definition: ColDef<ItemListRow>): ColDef<ItemListRow> {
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

function StatusCell({ data: row }: ICellRendererParams<ItemListRow>) {
  return row ? (
    <ItemStatusChips active={row.active} incomplete={row.missingAttributes.length > 0} />
  ) : null;
}
