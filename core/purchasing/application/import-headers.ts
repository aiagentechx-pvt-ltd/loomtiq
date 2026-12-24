import { invalid } from './errors';

const comparable = (header: string): string => header.trim().replace(/\s+/g, ' ').toLowerCase();

/** True when two column headers differ at most in capitals and spaces. */
export function isSameHeader(one: string, other: string): boolean {
  return comparable(one) === comparable(other);
}

/**
 * The header as the file writes it, or undefined when the file has no such column. Refuses a file
 * with two such columns, because the import cannot know which one to read.
 */
export function headerInFile(headers: readonly string[], wanted: string): string | undefined {
  const matches = headers.filter((header) => isSameHeader(header, wanted));
  if (matches.length > 1) {
    const found = matches.map((header) => `"${header}"`).join(', ');
    throw invalid('file', `The file has more than one column for "${wanted}": ${found}. Keep one.`);
  }
  return matches[0];
}

/** The column the person chose when the file has it, else the template's column. */
export function chosenOrTemplateHeader(
  headers: readonly string[],
  chosenHeader: string | undefined,
  templateHeader: string,
): string | undefined {
  const chosenInFile = chosenHeader === undefined ? undefined : headerInFile(headers, chosenHeader);
  return chosenInFile ?? headerInFile(headers, templateHeader);
}
