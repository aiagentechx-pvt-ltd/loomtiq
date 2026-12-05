/** A spreadsheet cell as read from a file. CSV cells are always strings. */
export type Cell = string | number | boolean | Date | null;

export interface RawRow {
  /** 1-based row number in the source file; the header is row 1. */
  rowNumber: number;
  cells: Cell[];
}

export interface RawTable {
  headers: string[];
  rows: RawRow[];
  /** Cells of the non-empty rows above the header row, when a reader was told where the headers are. */
  preamble?: Cell[][];
}

export type DateFormat =
  | 'YYYY-MM-DD'
  | 'DD/MM/YYYY'
  | 'MM/DD/YYYY'
  | 'DD-MM-YYYY'
  | 'DD.MM.YYYY'
  | 'YYYYMMDD'
  | 'DD/MM/YY'
  | 'MM/DD/YY'
  | 'serial';

/** What a file declares about how its dates and numbers are written (technical plan D33). */
export interface ImportFileSpec {
  dateFormat: DateFormat;
  decimalSeparator: '.' | ',';
  /** Required for two-digit-year formats: years below the pivot are 20xx, the rest 19xx. */
  twoDigitYearPivot?: number;
}

export type FieldType = 'text' | 'date' | 'decimal';

export interface TargetField {
  name: string;
  type: FieldType;
  label?: string;
  required?: boolean;
  /** Decimal fields: most decimal places the target allows. More are rejected, never rounded. */
  scale?: number;
  /** Decimal fields: total digits the target allows. Defaults to 20. */
  precision?: number;
}

export interface RowIssue {
  rowNumber: number;
  /** Target field the issue belongs to, or `*` for a whole-row issue. */
  field: string;
  /** Source column the value came from, when there is one. */
  column?: string;
  code: 'required' | 'invalid' | 'translation' | 'schema' | 'duplicate' | 'reference';
  message: string;
}

export class ImportParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportParseError';
  }
}

export class ImportMappingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportMappingError';
  }
}
