export type NumberingErrorCode =
  | 'invalid_template'
  | 'template_clash'
  | 'missing_context'
  | 'number_too_long'
  | 'series_not_found'
  | 'invalid_input';

/** Every failure of this package carries a stable `code`. */
export class NumberingError extends Error {
  constructor(
    readonly code: NumberingErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'NumberingError';
  }
}
