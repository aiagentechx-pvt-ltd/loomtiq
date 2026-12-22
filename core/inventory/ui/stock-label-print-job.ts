import type { ReactNode } from 'react';
import type { PrintLabelsCommand } from '@loomtiq/contracts';

/** What a print action is asked to print: the one handling unit or place of the line, and the label kind. */
export interface StockLabelPrintJob {
  subjectIds: string[];
  kind: PrintLabelsCommand['kind'];
}

/** The host's print and reprint buttons, such as on a Zebra. Without it the explorer shows no print button. */
export type StockLabelPrintAction = (job: StockLabelPrintJob) => ReactNode;
