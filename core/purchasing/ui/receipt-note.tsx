import { useEffect, useState } from 'react';
import { inventoryCommandLimits, type GoodsReceiptDetail } from '@loomtiq/contracts';
import { TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** What the clerk writes about the whole delivery. It is kept with the draft, and fixed by the confirm. */
export interface ReceiptNote {
  /** As the clerk typed it. */
  text: string;
  setText: (text: string) => void;
  /** Why it cannot be saved as it is; null when it can. */
  error: string | null;
}

/** True for a note longer than the server takes. */
export function isNoteTooLong(note: string): boolean {
  return note.trim().length > inventoryCommandLimits.noteLength;
}

/** Starts from the note of the open draft, once a load brings one. */
export function useReceiptNote(draft: GoodsReceiptDetail | null): ReceiptNote {
  const t = useMessages();
  const [text, setText] = useState('');
  useEffect(() => {
    if (draft) setText(draft.note ?? '');
  }, [draft]);
  const error = isNoteTooLong(text)
    ? t('purchasing.review.noteTooLong', { max: inventoryCommandLimits.noteLength })
    : null;
  return { text, setText, error };
}

export function ReceiptNoteField({ note, readOnly }: { note: ReceiptNote; readOnly: boolean }) {
  // The field comes back with the review, so an error shown before is shown again.
  const [wasLeft, setWasLeft] = useState(note.error !== null);
  return (
    <TextField
      name="goodsReceiptNote"
      labelKey="purchasing.review.note"
      value={note.text}
      onChange={note.setText}
      onBlur={() => setWasLeft(true)}
      readOnly={readOnly}
      error={wasLeft && note.error !== null ? note.error : undefined}
      optional
      multiline
    />
  );
}
