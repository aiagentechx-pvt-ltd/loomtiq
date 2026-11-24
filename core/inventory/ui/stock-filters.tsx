import type { StockLine, StockStateLabel } from '@loomtiq/contracts';
import { stockStatuses } from '@loomtiq/contracts';
import { Select, TextField, type SelectOption } from '@loomtiq/ui/form';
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

export interface StockFiltersProps {
  values: StockFilterValues;
  locations: readonly SelectOption<string>[];
  states: readonly StockStateLabel[];
  onChange: (values: StockFilterValues) => void;
}

export function StockFilters({ values, locations, states, onChange }: StockFiltersProps) {
  const t = useMessages();
  const all: SelectOption<string> = { value: '', label: t('inventory.filter.all') };
  const statusOptions: SelectOption<StockStatus | ''>[] = [
    { value: '', label: t('inventory.filter.all') },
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
      <Select
        aria-label={t('inventory.filter.location')}
        value={values.locationId}
        options={[all, ...locations]}
        onChange={(locationId) => {
          onChange({ ...values, locationId });
        }}
      />
      <Select
        aria-label={t('inventory.filter.status')}
        value={values.status}
        options={statusOptions}
        onChange={(status) => {
          onChange({ ...values, status });
        }}
      />
      <Select
        aria-label={t('inventory.filter.state')}
        value={values.stateKey}
        options={stateOptions}
        onChange={(stateKey) => {
          onChange({ ...values, stateKey });
        }}
      />
    </div>
  );
}
