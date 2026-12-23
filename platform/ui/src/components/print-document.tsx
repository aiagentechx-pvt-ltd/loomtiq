import type { ReactNode } from 'react';

export interface PrintDocumentProps {
  children: ReactNode;
  /** Translated name of the document, such as "Gate pass GP-00001". */
  ariaLabel: string;
  /** `full` lifts the A4 width cap on screen; the default keeps it. */
  width?: 'a4' | 'full';
}

/** One A4 document in a frame, on screen and on paper; the print preview shows only it. */
export function PrintDocument({ children, ariaLabel, width = 'a4' }: PrintDocumentProps) {
  return (
    <article
      className={
        width === 'full' ? 'lq-print-document lq-print-document-full' : 'lq-print-document'
      }
      aria-label={ariaLabel}
    >
      {children}
    </article>
  );
}
