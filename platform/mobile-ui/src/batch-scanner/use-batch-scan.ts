import { useRef, useState } from 'react';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';

/** What the screen says of a scanned code. `name` is what it knows the thing by: two labels of one thing have one name. */
export type BatchVerdict =
  | { kind: 'taken'; name: string }
  | { kind: 'refused'; reasonKey: MessageKey; reasonValues?: MessageValues };

/** What one read came to: a new name, one the batch already holds, or a code the screen refused. */
export type BatchRead =
  | { kind: 'new'; name: string }
  | { kind: 'repeated'; name: string }
  | { kind: 'refused'; code: string; reasonKey: MessageKey; reasonValues?: MessageValues };

export interface BatchScan {
  /** Every read, the newest last. */
  reads: readonly BatchRead[];
  /** The names taken, once each, in the order they were read. */
  taken: readonly string[];
  /** Judges a code, adds it, and says what it came to. */
  read: (code: string) => BatchRead;
  /** The names taken up to now, also by a read that is not drawn yet. */
  takenNow: () => readonly string[];
}

function readOf(earlier: readonly BatchRead[], code: string, verdict: BatchVerdict): BatchRead {
  if (verdict.kind === 'refused') return { ...verdict, code };
  const { name } = verdict;
  const isRepeated = earlier.some((read) => read.kind === 'new' && read.name === name);
  return { kind: isRepeated ? 'repeated' : 'new', name };
}

const namesTaken = (reads: readonly BatchRead[]): string[] =>
  reads.flatMap((read) => (read.kind === 'new' ? [read.name] : []));

/** The codes of one batch. The screen holds it, so that it knows what is lost when the person leaves. */
export function useBatchScan(judge: (code: string) => BatchVerdict): BatchScan {
  const [reads, setReads] = useState<readonly BatchRead[]>([]);
  // A camera can give two codes before the screen is drawn again.
  const latest = useRef(reads);
  return {
    reads,
    taken: namesTaken(reads),
    takenNow: () => namesTaken(latest.current),
    read: (scanned) => {
      const code = scanned.trim();
      const read = readOf(latest.current, code, judge(code));
      latest.current = [...latest.current, read];
      setReads(latest.current);
      return read;
    },
  };
}
