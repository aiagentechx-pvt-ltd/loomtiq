import type { ColDef } from 'ag-grid-community';
import { describe, expect, it } from 'vitest';
import { fillLastColumn } from './fill-last-column';

interface Row {
  code: string;
  name: string;
  note: string;
}

describe('fillLastColumn', () => {
  it('#549 TC3 lets the last visible unpinned column flex, keeping its width as its minimum', () => {
    const columns: ColDef<Row>[] = [
      { field: 'code', width: 120 },
      { field: 'name', width: 200 },
      { field: 'note', width: 160, hide: true },
      { colId: 'actions', pinned: 'right', width: 120 },
    ];
    const filled = fillLastColumn(columns) as ColDef<Row>[];
    expect(filled[1]).toMatchObject({ field: 'name', flex: 1, minWidth: 200 });
    expect(filled[0]?.flex).toBeNull();
    expect(filled[2]?.flex).toBeUndefined();
    expect(filled[3]?.flex).toBeUndefined();
  });

  it('#549 TC3 clears flex when the column chooser hides or shows a column', () => {
    const shown: ColDef<Row>[] = [
      { field: 'code', width: 120 },
      { field: 'name', width: 200 },
      { field: 'note', width: 160 },
    ];
    const hidden = shown.map((column) =>
      column.field === 'note' ? { ...column, hide: true } : column,
    );
    expect((fillLastColumn(hidden) as ColDef<Row>[])[1]?.flex).toBe(1);
    const again = fillLastColumn(shown) as ColDef<Row>[];
    expect(again.map((column) => column.flex)).toEqual([null, null, 1]);
  });

  it('#549 TC3 leaves columns alone when one already flexes', () => {
    const columns: ColDef<Row>[] = [
      { field: 'code', flex: 1 },
      { field: 'name', width: 200 },
    ];
    expect(fillLastColumn(columns)).toBe(columns);
  });

  it('#549 TC3 keeps a minimum width a column already sets', () => {
    const filled = fillLastColumn<Row>([{ field: 'code', width: 160, minWidth: 100 }]);
    expect(filled?.[0]).toMatchObject({ flex: 1, minWidth: 100 });
  });
});
