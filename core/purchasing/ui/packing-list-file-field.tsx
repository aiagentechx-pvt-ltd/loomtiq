import { useId, useRef, type ChangeEvent } from 'react';
import { Button } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface PackingListFileFieldProps {
  /** The chosen file, whose name shows beside the button. */
  file: File | null;
  disabled: boolean;
  onFile: (file: File | null) => void;
}

/** The browser's own file box is hidden: it is cleared after each choice and would say that no file is chosen. */
export function PackingListFileField({ file, disabled, onFile }: PackingListFileFieldProps) {
  const t = useMessages();
  const inputId = useId();
  const labelId = `${inputId}-label`;
  const chosenId = `${inputId}-chosen`;
  const inputRef = useRef<HTMLInputElement>(null);
  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0] ?? null;
    // Emptied, so that the same file can be chosen again after it was corrected.
    event.target.value = '';
    onFile(next);
  }
  return (
    <div className="lq-field">
      <label id={labelId} className="lq-field-label" htmlFor={inputId}>
        {t('purchasing.packingListUpload.file')}
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        hidden
        disabled={disabled}
        accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
        onChange={chooseFile}
      />
      <div className="lq-actions">
        <Button
          disabled={disabled}
          aria-describedby={`${labelId} ${chosenId}`}
          onClick={() => inputRef.current?.click()}
        >
          {t('purchasing.packingListUpload.chooseFile')}
        </Button>
        <span id={chosenId} role="status">
          {file?.name}
        </span>
      </div>
    </div>
  );
}
