import type { ColDef, ColTypeDef, ValueFormatterParams } from 'ag-grid-community';
import { formatBranchDate, formatBranchDateTime } from '../datetime/format';

export const lqColumnTypeNames = ['text', 'code', 'date', 'dateTime', 'number', 'status'] as const;

export type LqColumnType = (typeof lqColumnTypeNames)[number];

function textValue(params: ValueFormatterParams): string {
  if (params.value === null || params.value === undefined || params.value === '') {
    return '';
  }
  return String(params.value);
}

/** Column types shared by every ui grid. Dates use the branch-zone formatter. */
export function lqColumnTypes(timeZone: string): Record<LqColumnType, ColTypeDef> {
  return {
    text: {
      valueFormatter: textValue,
    },
    code: {
      // The same look as `Code`: the body font in tabular figures, not monospace.
      cellClass: 'lq-code',
      valueFormatter: textValue,
    },
    date: {
      valueFormatter: (params) =>
        params.value ? formatBranchDate(String(params.value), timeZone) : '',
    },
    dateTime: {
      valueFormatter: (params) =>
        params.value ? formatBranchDateTime(String(params.value), timeZone) : '',
    },
    number: {
      cellStyle: { textAlign: 'right' },
      valueFormatter: (params) =>
        params.value === null || params.value === undefined ? '' : String(params.value),
    },
    status: {
      valueFormatter: textValue,
    },
  };
}

export function textColumn<T>(field: ColDef<T>['field'], headerName: string): ColDef<T> {
  return { field, headerName, type: 'text' };
}
