import type { OutboundDocument } from '@loomtiq/integration';
import { csvLines } from './csv-lines';
import type { FileSettings } from './file-settings';

/** A document and the name of its file. */
export interface NamedDocument {
  readonly reference: string;
  readonly fileName: string;
}

export interface FileDocument extends NamedDocument {
  readonly content: string;
}

/** The original of a reversal: the reference it was sent with, and the number a person typed if they marked it posted. */
function originalOf({ original }: OutboundDocument) {
  return (
    original && {
      reference: original.reference,
      documentNumber: original.externalReference.documentNumber,
      year: original.externalReference.year,
    }
  );
}

/** The name of the one file a delivery becomes: `<flow>-<reference>.<format>`. */
export function fileNameOf(
  { reference, record }: OutboundDocument,
  format: FileSettings['format'],
): string {
  return `${record.kind}-${reference}.${format}`;
}

export function fileContentOf(document: OutboundDocument, format: FileSettings['format']): string {
  if (format === 'csv') return csvLines(document);
  const { reference, record } = document;
  return JSON.stringify({ reference, original: originalOf(document), record }, null, 2);
}
