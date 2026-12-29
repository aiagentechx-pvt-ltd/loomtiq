import type { StockLine, StockStateLabel } from '@loomtiq/contracts';
import { stockStatuses } from '@loomtiq/contracts';
import { DisabledReason, LookupSelect, TextField, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type StockStatus = StockLine['status'];

export type StockGrouping = 'none' | 'item_lot' | 'place';

export interface StockFilterValues {
  search: string;
  /** An empty string means every location, status or state. */
  locationId: string;
  status: StockStatus | '';
  stateKey: string;
  groupBy: StockGrouping;
}

export const noStockFilters: StockFilterValues = {
  search: '',
  locationId: '',
  status: '',
  stateKey: '',
  groupBy: 'none',
};

export function hasStockFilter(values: StockFilterValues): boolean {
  return (
    values.search !== '' ||
    values.locationId !== '' ||
    values.status !== '' ||
    values.stateKey !== ''
  );
}

function isStockStatus(value: string): value is StockStatus {
  return stockStatuses.some((status) => status === value);
}

export interface StockFiltersProps {
  values: StockFilterValues;
  locations: readonly SelectOption<string>[];
  states: readonly StockStateLabel[];
  onChange: (values: StockFilterValues) => void;
}

/** The one value an unbuilt filter shows; LookupSelect reads an empty value as nothing chosen. */
const UNBUILT_CHOICE = 'all';

function isGrouping(value: string): value is StockGrouping {
  return value === 'none' || value === 'item_lot' || value === 'place';
}

/** Store stays drawn for the mockup's slot and says why it is turned off. */
function StoreFilter() {
  const t = useMessages();
  return (
    <LookupSelect
      labelKey="inventory.stock.store.label"
      name="storeId"
      filter
      disabled
      hint={t('inventory.stock.store.reason')}
      value={UNBUILT_CHOICE}
      options={[{ value: UNBUILT_CHOICE, label: t('inventory.stock.store.all') }]}
    />
  );
}

function GroupByFilter({
  value,
  onChange,
}: {
  value: StockGrouping;
  onChange: (groupBy: StockGrouping) => void;
}) {
  const t = useMessages();
  return (
    <>
      <LookupSelect
        labelKey="inventory.stock.groupBy.label"
        name="groupBy"
        filter
        value={value}
        options={[
          { value: 'none', label: t('inventory.stock.groupBy.none') },
          { value: 'item_lot', label: t('inventory.stock.groupBy.itemLot') },
          { value: 'place', label: t('inventory.stock.groupBy.place') },
        ]}
        onChange={(chosen) => {
          onChange(isGrouping(chosen) ? chosen : 'none');
        }}
      />
      <DisabledReason reason={t('inventory.stock.groupBy.customerOrder.reason')}>
        {t('inventory.stock.groupBy.customerOrder')}
      </DisabledReason>
    </>
  );
}

function StockValueFilters({ values, locations, states, onChange }: StockFiltersProps) {
  const t = useMessages();
  const allLabel = t('inventory.filter.all');
  const all: SelectOption<string> = { value: '', label: allLabel };
  const statusOptions: SelectOption<string>[] = [
    all,
    ...stockStatuses.map((status) => ({ value: status, label: t(`inventory.status.${status}`) })),
  ];
  const stateOptions = [
    all,
    ...states.map((state) => ({ value: state.key, label: state.label })),
  ];
  return (
    <>
      <TextField
        labelKey="inventory.filter.search"
        name="search"
        value={values.search}
        onChange={(search) => {
          onChange({ ...values, search });
        }}
      />
      <LookupSelect
        labelKey="inventory.filter.location"
        name="locationId"
        filter
        placeholder={allLabel}
        value={values.locationId}
        options={[all, ...locations]}
        onChange={(locationId) => {
          onChange({ ...values, locationId });
        }}
      />
      <LookupSelect
        labelKey="inventory.filter.status"
        name="status"
        filter
        placeholder={allLabel}
        value={values.status}
        options={statusOptions}
        onChange={(chosen) => {
          onChange({ ...values, status: isStockStatus(chosen) ? chosen : '' });
        }}
      />
      <LookupSelect
        labelKey="inventory.filter.state"
        name="stateKey"
        filter
        placeholder={allLabel}
        value={values.stateKey}
        options={stateOptions}
        onChange={(stateKey) => {
          onChange({ ...values, stateKey });
        }}
      />
    </>
  );
}

export function StockFilters(props: StockFiltersProps) {
  const { values, onChange } = props;
  return (
    <div className="lq-form-grid">
      <StockValueFilters {...props} />
      <StoreFilter />
      <GroupByFilter
        value={values.groupBy}
        onChange={(groupBy) => {
          onChange({ ...values, groupBy });
        }}
      />
    </div>
  );
}
