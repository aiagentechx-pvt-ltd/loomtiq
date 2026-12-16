import type { ColDef, ColGroupDef } from 'ag-grid-community';

type Column<T> = ColDef<T> | ColGroupDef<T>;

function isPlainColumn<T>(column: Column<T>): column is ColDef<T> {
  return !('children' in column);
}

/**
 * Lets the last visible, unpinned column take the width the others leave, so no empty band sits
 * between the columns and a right-pinned actions column. A grid where a column already flexes
 * fills its width and is left as it is.
 */
export function fillLastColumn<T>(columns: readonly Column<T>[] | null | undefined) {
  if (!columns) {
    return columns;
  }
  const centre = (column: Column<T>) => isPlainColumn(column) && !column.pinned && !column.hide;
  if (columns.some((column) => centre(column) && isPlainColumn(column) && column.flex)) {
    return columns;
  }
  // `findLastIndex` is ES2023; the kit compiles against ES2022.
  let last = -1;
  columns.forEach((column, index) => {
    if (centre(column)) {
      last = index;
    }
  });
  if (last < 0) {
    return columns;
  }
  return columns.map((column, index) => {
    if (!isPlainColumn(column) || !centre(column)) {
      return column;
    }
    if (index === last) {
      // Its set width becomes the narrowest it may get.
      return { ...column, flex: 1, minWidth: column.minWidth ?? column.width };
    }
    // AG Grid keeps a flex from earlier defs when it is left out, so the one given before is cleared.
    return { ...column, flex: null };
  });
}
