import { useId, type ReactNode } from 'react';
import { Button } from './controls';

export interface DisabledReasonProps {
  children: ReactNode;
  /** Visible line saying why the action cannot run yet; tied to the button with `aria-describedby`. */
  reason: string;
  primary?: boolean;
  /** A destructive action: the turned-off button keeps its danger colour and dashed edge. */
  danger?: boolean;
}

/**
 * A turned-off action with a dashed edge and a visible reason line beside or below it, not a
 * tooltip. The reason sits next in the reading order when the button cannot take focus.
 */
export function DisabledReason({ children, reason, primary, danger }: DisabledReasonProps) {
  const reasonId = useId();
  return (
    <div className={danger ? 'lq-disabled-reason lq-disabled-reason-danger' : 'lq-disabled-reason'}>
      <Button disabled primary={primary} danger={danger} aria-describedby={reasonId}>
        {children}
      </Button>
      <span id={reasonId} className="lq-disabled-reason-text">
        {reason}
      </span>
    </div>
  );
}
