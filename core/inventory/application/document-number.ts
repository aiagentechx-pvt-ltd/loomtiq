import { documentNumberErrors } from '@loomtiq/contracts';
import { isUniqueViolationOn } from '@loomtiq/write';
import { refuseWith } from './line-support';

interface NewDocumentNumber {
  readonly documentType: string;
  readonly number: string;
  /** The unique index that keeps the number of this document type to one document. */
  readonly uniqueIndex: string;
}

/** Two number series can print one number, so a number another document holds is refused by name. */
export async function refuseTakenNumber<Result>(
  write: Promise<Result>,
  { documentType, number, uniqueIndex }: NewDocumentNumber,
): Promise<Result> {
  try {
    return await write;
  } catch (error) {
    if (isUniqueViolationOn(error, uniqueIndex)) {
      refuseWith(documentNumberErrors.numberTaken, 'number', `${documentType} ${number}`);
    }
    throw error;
  }
}
