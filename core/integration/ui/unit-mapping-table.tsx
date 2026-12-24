import { useRef } from 'react';
import { integrationLimits } from '@loomtiq/contracts';
import { LineItems, type LookupOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { MappingRow } from './mapping-draft';

const decimalsOptions = Array.from(
  { length: integrationLimits.externalDecimalsMax + 1 },
  (_, n) => ({ value: String(n), label: String(n) }),
);

export interface UnitMappingTableProps {
  rows: readonly MappingRow[];
  /** Loomtiq's units, by code. */
  units: readonly LookupOption[];
  /** By `<row key>/<column>`. */
  errors: Record<string, string>;
  onChange: (rows: MappingRow[]) => void;
}

/** One row for each mapped unit: its code in the connected system and the decimals kept there. */
export function UnitMappingTable({ rows, units, errors, onChange }: UnitMappingTableProps) {
  const t = useMessages();
  const tableRef = useRef<HTMLDivElement>(null);
  const addedRows = useRef(0);
  const unlisted = rows.filter(
    (row) => row.unit !== '' && !units.some((option) => option.value === row.unit),
  );

  function changeRows(next: MappingRow[]) {
    onChange(next);
    if (next.length < rows.length) {
      // The pressed button goes away with its row, so the keyboard would start again at the top.
      tableRef.current?.querySelector<HTMLElement>('.lq-line-items-bar button')?.focus();
    }
  }

  return (
    <div ref={tableRef}>
      <LineItems
        columns={[
          {
            key: 'unit',
            label: t('integration.mapping.column.unit'),
            kind: 'select',
            options: [...units, ...unlisted.map(({ unit }) => ({ value: unit, label: unit }))],
          },
          {
            key: 'externalUnitCode',
            label: t('integration.mapping.column.externalUnit'),
            kind: 'text',
          },
          {
            key: 'decimals',
            label: t('integration.mapping.column.decimals'),
            kind: 'select',
            options: decimalsOptions,
          },
        ]}
        rows={rows}
        rowKey={(row) => row.key}
        errors={errors}
        addLabelKey="integration.mapping.add"
        createRow={() => {
          addedRows.current += 1;
          return {
            key: `added-${addedRows.current}`,
            unit: '',
            externalUnitCode: '',
            decimals: '',
          };
        }}
        onChange={changeRows}
      />
    </div>
  );
}
