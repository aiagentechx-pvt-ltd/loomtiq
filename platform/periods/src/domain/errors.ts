export type PeriodErrorCode =
  | 'invalid_date'
  | 'invalid_calendar'
  | 'invalid_months'
  | 'no_period'
  | 'period_closed'
  | 'period_soft_closed'
  | 'transition_not_allowed'
  | 'transition_forbidden'
  | 'reason_required'
  | 'period_overlap'
  | 'fiscal_year_exists'
  | 'not_found';

/** Every failure of this package carries a stable `code`. */
export class PeriodError extends Error {
  constructor(
    readonly code: PeriodErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PeriodError';
  }
}
