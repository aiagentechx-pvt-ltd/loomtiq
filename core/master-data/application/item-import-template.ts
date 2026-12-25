import { writeXlsx } from '@loomtiq/migration';
import type { ItemDefinitionTopics } from '../domain/pack';
import { itemImportColumns } from './item-import-columns';

export interface ItemImportTemplateFile {
  readonly name: string;
  readonly contentType: string;
  readonly body: Uint8Array;
}

/** An empty workbook to fill in. Its cells are text, so a code or a decimal keeps the form it is typed in. */
export async function buildItemImportTemplate(
  definitions: ItemDefinitionTopics,
): Promise<ItemImportTemplateFile> {
  const headers = itemImportColumns(definitions).map((column) => column.header);
  return {
    name: 'item-import.xlsx',
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    body: await writeXlsx([
      { name: 'Items', headers, rows: [], textColumns: headers.map((_, index) => index) },
    ]),
  };
}
