import type { ReactNode } from 'react';
import { PlanTableCard } from '@loomtiq/ui/form';

export interface TitledTableProps {
  /** Already translated; it names the table and the region that scrolls when it is wide. */
  title: string;
  /** The heading cells, in one row. */
  headings: ReactNode;
  /** The body rows. */
  children: ReactNode;
  /** Below the table, such as a button that adds a row. */
  footer?: ReactNode;
}

/** One card with a heading and a table: a part of a record. */
export function TitledTable({ title, headings, children, footer }: TitledTableProps) {
  return (
    <PlanTableCard
      label={title}
      toolbar={<h2 className="lq-section-card-heading">{title}</h2>}
      footer={footer}
    >
      <table className="lq-plan-table" aria-label={title}>
        <thead>
          <tr>{headings}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </PlanTableCard>
  );
}
