import { Select as AntSelect } from 'antd';
import { useId } from 'react';
import { useServerSearch } from './server-search';

/** The width of a compact select, such as a dock or store picker beside other actions. */
const COMPACT_WIDTH_PX = 200;

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

export interface SelectProps<T extends string> {
  'aria-label': string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  id?: string;
  value?: T;
  options: readonly SelectOption<T>[];
  placeholder?: string;
  disabled?: boolean;
  status?: '' | 'error';
  /** `filled` in filter bars and toolbars, outlined everywhere else. */
  variant?: 'outlined' | 'filled';
  /** `compact` is about 200px and shrinks on a narrow width; the default fills its container. */
  width?: 'compact';
  /** Type to narrow a long list of options by their label. */
  searchable?: boolean;
  /** Server search: the options are the server's answer, not narrowed by the kit. Once per typing pause. */
  onSearch?: (text: string) => void;
  /** More options exist: the list ends with a "Load more" row. */
  hasMore?: boolean;
  onLoadMore?: () => void;
  loading?: boolean;
  onChange?: (value: T) => void;
}

export function Select<T extends string>({
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  id: idProp,
  value,
  options,
  placeholder,
  disabled,
  status,
  variant,
  width,
  searchable,
  onSearch,
  hasMore,
  onLoadMore,
  loading,
  onChange,
}: SelectProps<T>) {
  const serverSearch = useServerSearch({ value, options, onSearch, hasMore, onLoadMore });
  // Its own id: antd falls back to one shared id in tests, which breaks other labels on the page.
  const generatedId = useId();
  const id = idProp ?? generatedId;
  return (
    <AntSelect<string>
      id={id}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      aria-invalid={ariaInvalid || undefined}
      status={status}
      value={value}
      options={[...options]}
      placeholder={placeholder}
      disabled={disabled}
      variant={variant}
      loading={loading}
      showSearch={searchable ? { optionFilterProp: 'label' } : undefined}
      {...serverSearch?.props}
      style={
        width === 'compact' ? { width: COMPACT_WIDTH_PX, maxWidth: '100%' } : { width: '100%' }
      }
      onChange={(next) => {
        if (serverSearch?.takeLoadMore(next)) return;
        const chosen = options.find((option) => option.value === next);
        if (chosen) onChange?.(chosen.value);
      }}
    />
  );
}
