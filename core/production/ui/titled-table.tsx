import type { ReactNode } from 'react';
import { PlanTableCard } from '@loomtiq/ui/form';

export interface TitledTableProps {
  /** Already translated; it names the table and the region that scrolls when it is wide. */
  title: string;
  /** The heading cells, in one row. */
  headings: ReactNode;
  /** The body rows. */
  children: ReactNode;
}

/** One card with a heading and a table: a part of a record. */
export function TitledTable({ title, headings, children }: TitledTableProps) {
  return (
    <PlanTableCard label={title} toolbar={<h2 className="lq-section-card-heading">{title}</h2>}>
      <table className="lq-plan-table" aria-label={title}>
        <thead>
          <tr>{headings}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </PlanTableCard>
  );
}
