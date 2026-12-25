import { itemImportErrors } from '@loomtiq/contracts';
import type { ItemDefinitionTopics } from '../domain/pack';
import { invalid } from './deps';
import { isSameHeader, itemImportColumns } from './item-import-columns';
import { ItemImportRefusal } from './item-import-refusal';

/** Runs before any row is read. A column nobody reads would lose what the customer typed in it. */
export function assertImportHeaders(
  definitions: ItemDefinitionTopics,
  headers: readonly string[],
): void {
  const columns = itemImportColumns(definitions);
  const unknown = headers.filter(
    (header) => !columns.some((column) => isSameHeader(column.header, header)),
  );
  if (unknown.length > 0) {
    throw refusedHeaders('columnUnknown', unknown);
  }
  const missing = columns.filter(
    ({ header, required }) =>
      required && !headers.some((candidate) => isSameHeader(candidate, header)),
  );
  if (missing.length > 0) {
    throw refusedHeaders(
      'columnMissing',
      missing.map(({ header }) => header),
    );
  }
  assertNoDoubledHeader(headers);
}

function assertNoDoubledHeader(headers: readonly string[]): void {
  const doubled = headers.filter(
    (header) => headers.filter((candidate) => isSameHeader(candidate, header)).length > 1,
  );
  if (doubled.length > 0) {
    const found = doubled.map((header) => `"${header}"`).join(', ');
    throw invalid('file', `The file has the same column more than once: ${found}. Keep one.`);
  }
}

function refusedHeaders(
  reason: 'columnUnknown' | 'columnMissing',
  headers: readonly string[],
): ItemImportRefusal {
  const error = itemImportErrors[reason];
  return new ItemImportRefusal(
    error,
    headers.map((header) => ({ field: header, message: `${error.message} ("${header}")` })),
  );
}
