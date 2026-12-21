import { Select, type RefSelectProps } from 'antd';
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';
import { FieldChrome, LookupSelectNotes, useLookupNames, type LookupOption } from './fields';

export interface MultiLookupSelectProps {
  labelKey: MessageKey;
  /** One hidden input is posted for each chosen value under this name. */
  name: string;
  /** The chosen values, in the order they were chosen. */
  values: string[];
  options: LookupOption[];
  /** Shown only while nothing is chosen, as rc-select does. */
  placeholder?: string;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
  loading?: boolean;
  error?: string;
  onChange: (values: string[]) => void;
}

function labelOf(options: LookupOption[], value: string) {
  return options.find((option) => option.value === value)?.label ?? value;
}

const CHIP_KEYS = ['Enter', ' ', 'Backspace', 'Delete'];

interface MultiChipProps {
  label: ReactNode;
  removeName: string;
  disabled?: boolean;
  onRemove: () => void;
}

function MultiChip({ label, removeName, disabled, onRemove }: MultiChipProps) {
  // rc-select's root handles these keys for the search input, so the button keeps them to itself.
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!CHIP_KEYS.includes(event.key)) return;
    event.stopPropagation();
    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      onRemove();
    }
  };
  return (
    <span className={disabled ? 'lq-multi-chip lq-multi-chip-disabled' : 'lq-multi-chip'}>
      {label}
      <button
        type="button"
        className="lq-multi-chip-remove"
        disabled={disabled}
        aria-label={removeName}
        onMouseDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onKeyDown={handleKeyDown}
        onClick={onRemove}
      >
        <span aria-hidden="true">{'✕'}</span>
      </button>
    </span>
  );
}

/** A field that picks several options and shows each chosen one as a chip with its own remove button. */
export function MultiLookupSelect({
  labelKey,
  name,
  values,
  options,
  placeholder,
  hint,
  required,
  disabled,
  loading,
  error,
  onChange,
}: MultiLookupSelectProps) {
  const t = useMessages();
  const { id, hintId, ariaLabel } = useLookupNames({ labelKey });
  const errorId = `${id}-error`;
  const invalid = Boolean(error);
  const describedBy = [hint ? hintId : undefined, error ? errorId : undefined]
    .filter(Boolean)
    .join(' ');
  const selectRef = useRef<RefSelectProps>(null);
  const removeValue = (value: string) => {
    onChange(values.filter((chosen) => chosen !== value));
    selectRef.current?.focus();
  };
  return (
    <FieldChrome id={id} labelKey={labelKey} required={required} error={error} errorId={errorId}>
      <Select<string[]>
        ref={selectRef}
        id={id}
        mode="multiple"
        aria-label={ariaLabel}
        aria-describedby={describedBy || undefined}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
        placeholder={placeholder}
        status={invalid ? 'error' : ''}
        loading={loading}
        disabled={disabled}
        value={values}
        options={options}
        optionFilterProp="label"
        style={{ width: '100%' }}
        onChange={onChange}
        tagRender={({ value, label }) => (
          <MultiChip
            label={label}
            removeName={t('form.multiSelect.remove', { label: labelOf(options, String(value)) })}
            disabled={disabled}
            onRemove={() => removeValue(String(value))}
          />
        )}
      />
      {values.map((value) => (
        <input key={value} type="hidden" name={name} value={value} />
      ))}
      <LookupSelectNotes hintId={hintId} hint={hint} loading={loading} t={t} />
    </FieldChrome>
  );
}
