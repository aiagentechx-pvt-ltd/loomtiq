import { useId, type ReactElement, type ReactNode } from 'react';
import { primaryActionCount } from './record-card';

export interface BoardProps {
  /** `BoardColumn`s, side by side while they fit. */
  children?: ReactNode;
}

/** A row of columns, such as a worklist by stage. */
export function Board({ children }: BoardProps): ReactElement {
  return <div className="lq-kanban">{children}</div>;
}

export interface BoardColumnProps {
  /** Already translated by the caller; it names the column. */
  title: string;
  /** How many cards the column holds; `null` while that is not known, which shows no chip. */
  count: number | null;
  children?: ReactNode;
}

/** One column of a `Board`, named by its heading, with the count chip at the end of the heading. */
export function BoardColumn({ title, count, children }: BoardColumnProps): ReactElement {
  const titleId = useId();
  return (
    <section className="lq-kanban-column" aria-labelledby={titleId}>
      <h3 id={titleId} className="lq-kanban-column-head">
        {title}
        {count === null ? null : (
          <>
            {' '}
            <span className="lq-count">{count}</span>
          </>
        )}
      </h3>
      {children}
    </section>
  );
}

export interface BoardCardLine {
  text: string;
  /** Secondary text, such as the supplier or the place. */
  muted?: boolean;
}

export interface BoardCardProps {
  /** Already translated by the caller; the button that opens the record. */
  title: string;
  onOpen: () => void;
  /** Chips at the end of the head, usually `StatusChip`s. */
  flags?: ReactNode;
  lines: readonly BoardCardLine[];
  /** Extra content under the lines, such as a progress bar. */
  children?: ReactNode;
  actions?: ReactNode;
}

/**
 * One record in a `BoardColumn`: the title that opens it and its flags, then the lines, then the
 * actions. At most one primary action in `actions`.
 */
export function BoardCard({
  title,
  onOpen,
  flags,
  lines,
  children,
  actions,
}: BoardCardProps): ReactElement {
  if (actions !== undefined && primaryActionCount(actions) > 1) {
    throw new Error('BoardCard allows at most one primary action');
  }

  return (
    <article className="lq-kanban-card">
      <header className="lq-kanban-card-head">
        <button
          type="button"
          className="lq-kanban-card-title"
          onClick={() => {
            onOpen();
          }}
        >
          {title}
        </button>
        {flags}
      </header>
      {lines.map((line, position) => (
        <span
          key={`${position}-${line.text}`}
          className={line.muted ? 'lq-kanban-line lq-kanban-line-muted' : 'lq-kanban-line'}
        >
          {line.text}
        </span>
      ))}
      {children}
      {actions ? <div className="lq-kanban-card-actions">{actions}</div> : null}
    </article>
  );
}
