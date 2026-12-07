import { textOrDash } from '@loomtiq/ui/form';

type PackageCount = { typeKey: string; count: number };

/** Joins package counts for the Packages column, or a dash when none are declared. */
export function packageCountsText(
  entries: readonly PackageCount[],
  formatEntry: (count: number, typeKey: string) => string,
): string {
  if (entries.length === 0) {
    return textOrDash(null);
  }
  return entries.map((entry) => formatEntry(entry.count, entry.typeKey)).join(', ');
}
