import { useId } from 'react';
import { Select, type SelectOption } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

/** A `Select` under its visible name. `LookupSelect` would hand back a plain string, not the option's type. */
export function NamedSelect<T extends string>(props: {
  labelKey: MessageKey;
  id?: string;
  /** Left out while nothing is chosen. */
  value?: T;
  placeholder?: string;
  options: readonly SelectOption<T>[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const t = useMessages();
  const generatedId = useId();
  const id = props.id ?? generatedId;
  return (
    <div className="lq-field">
      <label className="lq-field-label" htmlFor={id}>
        {t(props.labelKey)}
      </label>
      <Select
        id={id}
        aria-label={t(props.labelKey)}
        value={props.value}
        placeholder={props.placeholder}
        disabled={props.disabled}
        options={props.options}
        onChange={props.onChange}
      />
    </div>
  );
}
