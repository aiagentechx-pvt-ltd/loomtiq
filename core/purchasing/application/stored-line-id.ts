import { isUniqueViolationOn } from '@loomtiq/write';
import { invalid } from './errors';

const LINE_ID_IN_USE = 'A line id is already in use. Send a new line without an id.';

/** Refuses a save whose line id is already stored, when the error comes from that primary key. */
export function refuseStoredLineId(error: unknown, linePrimaryKey: string): void {
  if (isUniqueViolationOn(error, linePrimaryKey)) {
    throw invalid('lines', LINE_ID_IN_USE);
  }
}
