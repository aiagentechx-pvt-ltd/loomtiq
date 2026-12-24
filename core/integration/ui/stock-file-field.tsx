import { useId, useRef, type ChangeEvent } from 'react';
import { Button } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** Chooses the stock file. The browser's own box is hidden, because it cannot be named or styled. */
export function StockFileField({
  file,
  error,
  onChoose,
}: {
  file: File | null;
  error: string | undefined;
  onChoose: (file: File) => void;
}) {
  const t = useMessages();
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const labelId = `${inputId}-label`;
  const stateId = `${inputId}-state`;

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
      <label id={labelId} className="lq-field-label" htmlFor={inputId}>
        {t('integration.stockFile.file')}
        <span aria-hidden="true"> *</span>
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        hidden
        accept=".csv,.xlsx"
        onChange={chooseFile}
      />
      <div className="lq-actions">
        <Button
          aria-describedby={`${labelId} ${stateId}`}
          onClick={() => inputRef.current?.click()}
        >
          {t('integration.stockFile.choose')}
        </Button>
        <span id={stateId} role="status" className={error ? 'lq-field-error' : undefined}>
          {error ?? file?.name}
        </span>
      </div>
    </div>
  );
}
