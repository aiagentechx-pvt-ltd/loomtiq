import { PeriodError } from './errors';

export const PERIOD_STATUSES = ['open', 'soft_closed', 'closed'] as const;
export type PeriodStatus = (typeof PERIOD_STATUSES)[number];

/**
 * What a caller must be allowed to do to make a transition. The package does
 * not know permission keys: the caller maps these to its own.
 */
export type PeriodRight = 'soft_close' | 'close' | 'reopen';

/** `can` answers whether the acting user holds a right. */
export interface PeriodRights {
  readonly can: (right: PeriodRight) => boolean;
}

const TRANSITIONS: ReadonlyArray<{ from: PeriodStatus; to: PeriodStatus; right: PeriodRight }> = [
  { from: 'open', to: 'soft_closed', right: 'soft_close' },
  { from: 'soft_closed', to: 'open', right: 'soft_close' },
  { from: 'soft_closed', to: 'closed', right: 'close' },
  { from: 'closed', to: 'soft_closed', right: 'reopen' },
];

/**
 * Allowed: open <-> soft_closed, soft_closed -> closed, and closed -> soft_closed
 * (a reopen, which needs a reason). A closed period never goes straight to open.
 */
export function assertTransition(
  from: PeriodStatus,
  to: PeriodStatus,
  rights: PeriodRights,
  reason?: string,
): void {
  const rule = TRANSITIONS.find((entry) => entry.from === from && entry.to === to);
  if (!rule) {
    throw new PeriodError('transition_not_allowed', `Cannot move a period from ${from} to ${to}.`);
  }
  if (!rights.can(rule.right)) {
    throw new PeriodError(
      'transition_forbidden',
      `Moving a period from ${from} to ${to} is not permitted.`,
    );
  }
  if (rule.right === 'reopen' && (reason === undefined || reason.trim() === '')) {
    throw new PeriodError('reason_required', 'Reopening a closed period requires a reason.');
  }
}

/**
 * A closed period refuses every posting. A soft-closed period accepts one only
 * when the caller says the user may post to it.
 */
export function assertPostable(
  period: { readonly status: PeriodStatus },
  options: { readonly allowSoftClosed: boolean },
): void {
  if (period.status === 'closed') {
    throw new PeriodError('period_closed', 'Posting into a closed period is not allowed.');
  }
  if (period.status === 'soft_closed' && !options.allowSoftClosed) {
    throw new PeriodError(
      'period_soft_closed',
      'Posting into a soft-closed period needs permission.',
    );
  }
}
