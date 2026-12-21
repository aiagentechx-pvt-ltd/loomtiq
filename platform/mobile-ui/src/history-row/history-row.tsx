import { DataText } from '../data-text/data-text';
import { SplitRow } from '../split-row/split-row';

export interface HistoryRowProps {
  /** What happened and where, already written out. */
  text: string;
  /** The business date, already written out. */
  dateText: string;
}

/** One movement of the history: what happened at the left, its date at the right. */
export function HistoryRow({ text, dateText }: HistoryRowProps) {
  return (
    <SplitRow left={<DataText text={text} />} right={<DataText text={dateText} size="small" />} />
  );
}
