import { Input } from 'antd';
import { useId, useState, type KeyboardEvent } from 'react';
import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';

export interface ScanFieldProps {
  labelKey: MessageKey;
  /** Receives the trimmed code once, when Enter ends it. */
  onScan: (code: string) => void;
  /** Words under the box; omitted, the field says to scan or type a code. */
  hintKey?: MessageKey;
  disabled?: boolean;
  autoFocus?: boolean;
}

/**
 * A box for a keyboard-wedge scanner, which types the code and then Enter. Typing by hand works
 * the same way. Tab and blur send nothing.
 */
export function ScanField({
  labelKey,
  onScan,
  hintKey = 'scan.hint',
  disabled,
  autoFocus = true,
}: ScanFieldProps) {
  const t = useMessages();
  const id = useId();
  const hintId = `${id}-hint`;
  const [text, setText] = useState('');

  const sendOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') {
      return;
    }
    event.preventDefault();
    const code = text.trim();
    if (code.length === 0) {
      return;
    }
    onScan(code);
    setText('');
  };

  return (
    <div className="lq-field">
      <label className="lq-field-label" htmlFor={id}>
        {t(labelKey)}
      </label>
      <Input
        id={id}
        className="lq-scan-field"
        value={text}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="go"
        aria-describedby={hintId}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={sendOnEnter}
      />
      <p id={hintId} className="lq-field-hint">
        {t(hintKey)}
      </p>
    </div>
  );
}
