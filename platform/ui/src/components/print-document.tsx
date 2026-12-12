import type { ReactNode } from 'react';

export interface PrintDocumentProps {
  children: ReactNode;
  /** Translated name of the document, such as "Gate pass GP-00001". */
  ariaLabel: string;
}

/** One A4 document, bordered on screen; the print preview shows only it. */
export function PrintDocument({ children, ariaLabel }: PrintDocumentProps) {
  return (
    <article className="lq-print-document" aria-label={ariaLabel}>
      {children}
    </article>
  );
}
