import { useId, useRef, type ChangeEvent } from 'react';
import { Button } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

export interface ImportFileFieldProps {
  labelKey: MessageKey;
  /** The chosen file, whose name shows beside the button. */
  file: File | null;
  disabled?: boolean;
  onFile: (file: File | null) => void;
}

/** The browser's own file box is hidden: it is cleared after each choice and would say that no file is chosen. */
export function ImportFileField({ labelKey, file, disabled, onFile }: ImportFileFieldProps) {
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
        {t(labelKey)}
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
          {t('purchasing.importFile.choose')}
        </Button>
        <span id={chosenId} role="status">
          {file?.name}
        </span>
      </div>
    </div>
  );
}
