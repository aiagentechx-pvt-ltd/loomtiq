import { Children, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Button, type ButtonProps } from './controls';
import { FactList, type FactListEntry } from './fact-list';

type RecordFact = FactListEntry | false | null | undefined;

export function primaryActionCount(actions: ReactNode): number {
  let count = 0;
  const walk = (node: ReactNode): void => {
    for (const child of Children.toArray(node)) {
      if (isValidElement<ButtonProps>(child) && child.type === Button && child.props.primary) {
        count += 1;
        continue;
      }
      if (isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment) {
        walk(child.props.children);
      }
    }
  };
  walk(actions);
  return count;
}

export interface RecordCardProps {
  title: string;
  /** Sits under the title in secondary text. */
  subtitle?: string;
  /** When set, only the title is a link; the actions stay separate controls. */
  href?: string;
  /** Usually a `StatusChip`. */
  status?: ReactNode;
  facts?: readonly RecordFact[];
  actions?: ReactNode;
}

/**
 * One record on a hub or worklist: title and status, facts, then actions. At most one primary action
 * in `actions`.
 */
export function RecordCard({
  title,
  subtitle,
  href,
  status,
  facts,
  actions,
}: RecordCardProps): ReactElement {
  if (actions !== undefined && primaryActionCount(actions) > 1) {
    throw new Error('RecordCard allows at most one primary action');
  }

  const titleNode = href ? <a href={href}>{title}</a> : title;

  return (
    <article className="lq-record-card">
      <header className="lq-record-card-head">
        <div>
          <h3>{titleNode}</h3>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {status}
      </header>
      {facts ? <FactList entries={facts} /> : null}
      {actions ? <div className="lq-record-card-actions">{actions}</div> : null}
    </article>
  );
}
