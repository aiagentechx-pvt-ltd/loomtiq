import type { Printer } from '@loomtiq/contracts';
import { Input, Select, type SelectOption } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

const stateFilters = ['all', 'on', 'off'] as const;
type StateFilter = (typeof stateFilters)[number];

export interface PrinterFilterValues {
  text: string;
  state: StateFilter;
}

export const noPrinterFilters: PrinterFilterValues = { text: '', state: 'all' };

const STATE_LABELS: Record<StateFilter, MessageKey> = {
  all: 'labelling.printers.filter.all',
  on: 'labelling.printers.filter.on',
  off: 'labelling.printers.filter.off',
};

/** The printers whose name or address holds the text, and whose state is the one chosen. */
export function filterPrinters(
  printers: readonly Printer[],
  { text, state }: PrinterFilterValues,
): Printer[] {
  const needle = text.trim().toLowerCase();
  return printers.filter((printer) => {
    const stateMatches = state === 'all' || printer.active === (state === 'on');
    const textMatches =
      needle === '' || printer.name.toLowerCase().includes(needle) || printer.host.includes(needle);
    return stateMatches && textMatches;
  });
}

/** A search box and a state choice above the printer list. */
export function PrinterFilters({
  values,
  onChange,
}: {
  values: PrinterFilterValues;
  onChange: (values: PrinterFilterValues) => void;
}) {
  const t = useMessages();
  const options: SelectOption<StateFilter>[] = stateFilters.map((state) => ({
    value: state,
    label: t(STATE_LABELS[state]),
  }));
  return (
    <div className="lq-list-toolbar">
      <Input
        aria-label={t('labelling.printers.search')}
        value={values.text}
        onChange={(text) => {
          onChange({ ...values, text });
        }}
      />
      <Select
        aria-label={t('labelling.printers.filter.state')}
        variant="filled"
        width="compact"
        value={values.state}
        options={options}
        onChange={(state) => {
          onChange({ ...values, state });
        }}
      />
    </div>
  );
}
