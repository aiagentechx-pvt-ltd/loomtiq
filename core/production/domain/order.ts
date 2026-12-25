/**
 * draft: may still change, has no number. released: numbered, with its own copy of the recipe.
 * in_progress: something was issued, dispensed or reported. completed: all output is settled.
 * closed: its variances were reviewed. cancelled: withdrawn before it started.
 */
export const orderStatuses = [
  'draft',
  'released',
  'in_progress',
  'completed',
  'closed',
  'cancelled',
] as const;
