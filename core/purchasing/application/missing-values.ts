import type { MappedRow } from '@loomtiq/migration';

export interface MissingValue<Field extends string> {
  readonly field: Field;
  readonly rowNumbers: number[];
}

/**
 * The rows without a value for each field, so the preview can name what an import would leave empty.
 * A field without a column in the file counts as missing in every row. Leave such a field out, unless
 * its absence matters: a price needs a currency even when the file has no currency column. A value the
 * mapping refused is an issue of its row already, so it is not missing.
 */
export function missingValuesOf<Field extends string>(
  mapped: readonly MappedRow[],
  fields: readonly Field[],
): MissingValue<Field>[] {
  return fields
    .map((field) => ({
      field,
      rowNumbers: mapped
        .filter(({ values }) => values[field] === undefined)
        .filter(({ issues }) => !issues.some((issue) => issue.field === field))
        .map(({ rowNumber }) => rowNumber),
    }))
    .filter(({ rowNumbers }) => rowNumbers.length > 0);
}
