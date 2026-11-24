import { ianaTimeZoneSchema, type IanaTimeZone } from '@loomtiq/contracts';

/**
 * The branch's IANA zone. Null when no zone is stored.
 * This does not resolve a work date.
 */
export function branchTimeZone(record: { timeZone: string | null }): IanaTimeZone | null {
  if (record.timeZone === null) {
    return null;
  }
  return ianaTimeZoneSchema.parse(record.timeZone);
}
