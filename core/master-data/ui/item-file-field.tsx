import { useId, useRef, type ChangeEvent } from 'react';
import { Button } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface ItemFileFieldProps {
  fileName: string | undefined;
  hint: string;
  disabled: boolean;
  onChoose: (file: File) => void;
}

/** Chooses the item file. The browser's own box is hidden, because it cannot be named or styled. */
export function ItemFileField({ fileName, hint, disabled, onChoose }: ItemFileFieldProps) {
  const t = useMessages();
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const hintId = `${inputId}-hint`;

  function chooseFile({ target }: ChangeEvent<HTMLInputElement>) {
    const [chosen] = target.files ?? [];
    // Emptied, so that the same file can be chosen again after it was corrected.
    target.value = '';
    if (chosen !== undefined) {
      onChoose(chosen);
    }
  }

  return (
    <div className="lq-field">
      <label className="lq-field-label" htmlFor={inputId}>
        {t('item.import.file')}
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        hidden
        disabled={disabled}
        accept=".csv,.xlsx"
        onChange={chooseFile}
      />
      <div className="lq-actions">
        <Button
          disabled={disabled}
          aria-describedby={hintId}
          onClick={() => inputRef.current?.click()}
        >
          {t('item.import.choose')}
        </Button>
        <span role="status">{fileName}</span>
      </div>
      <p id={hintId} className="lq-section-note">
        {hint}
      </p>
    </div>
  );
}
