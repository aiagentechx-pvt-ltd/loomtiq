import type { ReactNode } from 'react';

export interface ActionBarProps {
  /** Actions at the start edge, such as a destructive one kept apart from the rest. */
  start: ReactNode;
  /** Actions at the end edge, the primary last. */
  children: ReactNode;
}

/**
 * The sticky action bar with actions at both ends. Each end wraps its own actions, and the ends
 * stack on a narrow width instead of overflowing.
 */
export function ActionBar({ start, children }: ActionBarProps) {
  return (
    <div className="lq-sticky-actions lq-sticky-actions-split">
      <div className="lq-action-bar-slot">{start}</div>
      <div className="lq-action-bar-slot">{children}</div>
    </div>
  );
}
