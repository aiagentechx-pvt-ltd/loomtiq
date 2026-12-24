import type { OutboundDocument } from '../application/adapter-port-draft';
import { csvLines } from './csv-lines';
import type { FileSettings } from './file-settings';

export interface FileName {
  readonly reference: string;
  readonly fileName: string;
}

export interface FileDocument extends FileName {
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

/** The one file a delivery becomes, named `<flow>-<reference>.<format>`. */
export function fileNameOf(
  { reference, record }: OutboundDocument,
  format: FileSettings['format'],
): FileName {
  return { reference, fileName: `${record.kind}-${reference}.${format}` };
}

export function fileContentOf(document: OutboundDocument, format: FileSettings['format']): string {
  if (format === 'csv') return csvLines(document);
  const { reference, record } = document;
  return JSON.stringify({ reference, original: originalOf(document), record }, null, 2);
}
