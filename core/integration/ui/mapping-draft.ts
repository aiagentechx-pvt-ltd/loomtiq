import {
  saveUnitMappingsSchema,
  type SaveUnitMappingsInput,
  type UnitMappings,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';

/** One row as typed. The kit's table keeps every cell as text; an empty one was not filled. */
export type MappingRow = {
  /** Tells the rows apart while their units change. Never sent. */
  key: string;
  unit: string;
  externalUnitCode: string;
  decimals: string;
};

/** The problem of each cell that does not fit, by `<row key>/<column>`, and of the whole list, by `rows`. */
export type CellProblems = Record<string, MessageKey>;

const problemOfColumn = {
  unit: 'integration.mapping.problem.unit',
  externalUnitCode: 'integration.mapping.problem.externalUnit',
  decimals: 'integration.mapping.problem.decimals',
} as const satisfies Partial<Record<keyof MappingRow, MessageKey>>;

function isMappingColumn(column: PropertyKey | undefined): column is keyof typeof problemOfColumn {
  return column !== undefined && Object.hasOwn(problemOfColumn, column);
}

/** The cell of each field the server can name, by the field's path in the command that was sent. */
export function cellsBySentField(sentKeys: readonly string[]): Map<string, string> {
  return new Map(
    sentKeys.flatMap((key, index) =>
      Object.keys(problemOfColumn).map((column): [string, string] => [
        `rows.${index}.${column}`,
        `${key}/${column}`,
      ]),
    ),
  );
}

export function rowsOf(saved: UnitMappings): MappingRow[] {
  return saved.rows.map(({ unit, externalUnitCode, decimals }) => ({
    key: unit,
    unit,
    externalUnitCode,
    decimals: String(decimals),
  }));
}

/** Whether the rows hold anything that is not saved. */
export function areRowsChanged(rows: readonly MappingRow[], saved: UnitMappings): boolean {
  const cells = (shown: readonly MappingRow[]) =>
    JSON.stringify(shown.map((row) => [row.unit, row.externalUnitCode, row.decimals]));
  return cells(rows) !== cells(rowsOf(saved));
}

function repeatedUnits(rows: readonly MappingRow[]): CellProblems {
  const repeated = rows.filter(
    (row) => row.unit !== '' && rows.some((other) => other !== row && other.unit === row.unit),
  );
  return Object.fromEntries(
    repeated.map((row) => [`${row.key}/unit`, 'integration.mapping.problem.repeated' as const]),
  );
}

/** The command that saves the rows as the version after `saved`, or the cells that do not fit. */
export function saveMappingsCommandOf(
  rows: readonly MappingRow[],
  saved: UnitMappings,
): { command: SaveUnitMappingsInput } | { problems: CellProblems } {
  const repeated = repeatedUnits(rows);
  const parsed = saveUnitMappingsSchema.safeParse({
    commandId: newCommandId(),
    connectionId: saved.connectionId,
    basedOnVersion: saved.version,
    rows: rows.map(({ unit, externalUnitCode, decimals }) => ({
      unit,
      externalUnitCode,
      // An empty cell must not become 0 decimals.
      decimals: decimals === '' ? null : Number(decimals),
    })),
  });
  if (parsed.success) {
    return { command: parsed.data };
  }
  const problems: CellProblems = {};
  for (const { path } of parsed.error.issues) {
    const [, rowIndex, column] = path;
    if (rowIndex === undefined) {
      problems.rows = 'integration.mapping.problem.tooMany';
    }
    const row = rows[Number(rowIndex)];
    if (row !== undefined && isMappingColumn(column)) {
      problems[`${row.key}/${column}`] = problemOfColumn[column];
    }
  }
  return { problems: { ...problems, ...repeated } };
}
