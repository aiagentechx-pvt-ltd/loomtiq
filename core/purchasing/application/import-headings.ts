import { invalid } from './errors';

const comparable = (heading: string): string => heading.trim().replace(/\s+/g, ' ').toLowerCase();

/** True when two headings differ at most in capitals and spaces. */
export function isSameHeading(one: string, other: string): boolean {
  return comparable(one) === comparable(other);
}

/**
 * The heading as the file writes it, or undefined when the file has no such column. Refuses a file
 * with two such columns, because the import cannot know which one to read.
 */
export function headingInFile(headers: readonly string[], wanted: string): string | undefined {
  const matches = headers.filter((header) => isSameHeading(header, wanted));
  if (matches.length > 1) {
    const found = matches.map((header) => `"${header}"`).join(', ');
    throw invalid('file', `The file has more than one column for "${wanted}": ${found}. Keep one.`);
  }
  return matches[0];
}
