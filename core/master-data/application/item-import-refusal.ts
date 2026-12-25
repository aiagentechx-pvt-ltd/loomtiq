import { itemImportErrors, itemImportLimits } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, type FieldError, type WriteFailureBody } from '@loomtiq/write';

const BYTES_PER_MEGABYTE = 1_000_000;

type ItemImportError = (typeof itemImportErrors)[keyof typeof itemImportErrors];

/** The whole file is refused. The answer carries the contract's own code, so a screen never reads English. */
export class ItemImportRefusal extends WriteError {
  override readonly status = 422;
  readonly refusalCode: ItemImportError['code'];

  constructor(error: ItemImportError, fields?: readonly FieldError[]) {
    super(WriteErrorCode.invalid, error.message, {
      fields: fields ?? [{ field: 'file', message: error.message }],
    });
    this.name = 'ItemImportRefusal';
    this.refusalCode = error.code;
  }

  override toBody(): WriteFailureBody {
    return { ...super.toBody(), code: this.refusalCode };
  }
}

export function fileTooLarge(): ItemImportRefusal {
  const megabytes = itemImportLimits.fileBytesMax / BYTES_PER_MEGABYTE;
  return new ItemImportRefusal(itemImportErrors.fileTooLarge, [
    { field: 'file', message: `The file is larger than ${megabytes} MB.` },
  ]);
}
