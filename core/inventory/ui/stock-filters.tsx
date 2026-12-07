import type { StockLine, StockStateLabel } from '@loomtiq/contracts';
import { stockStatuses } from '@loomtiq/contracts';
import { LookupSelect, TextField, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type StockStatus = StockLine['status'];

export interface StockFilterValues {
  search: string;
  /** An empty string means every location, status or state. */
  locationId: string;
  status: StockStatus | '';
  stateKey: string;
}

export const noStockFilters: StockFilterValues = {
  search: '',
  locationId: '',
  status: '',
  stateKey: '',
};

export function hasStockFilter(values: StockFilterValues): boolean {
  return Object.values(values).some((value) => value !== '');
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

export function StockFilters({ values, locations, states, onChange }: StockFiltersProps) {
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
    <div className="lq-form-grid">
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
    </div>
  );
}
