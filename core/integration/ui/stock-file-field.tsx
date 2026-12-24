import { useId, useRef } from 'react';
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
  const stateId = useId();
  return (
    <div className="lq-actions">
      <input
        ref={inputRef}
        type="file"
        hidden
        accept=".csv,.xlsx"
        aria-label={t('integration.stockFile.file')}
        onChange={({ target }) => {
          const [chosen] = target.files ?? [];
          // Emptied, so that the same file can be chosen again after it was corrected.
          target.value = '';
          if (chosen !== undefined) {
            onChoose(chosen);
          }
        }}
      />
      <Button aria-describedby={stateId} onClick={() => inputRef.current?.click()}>
        {t('integration.stockFile.choose')}
      </Button>
      <span id={stateId} role="status" className={error ? 'lq-field-error' : undefined}>
        {error ?? file?.name}
      </span>
    </div>
  );
}
