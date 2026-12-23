import { DatePicker, Input, InputNumber, Segmented, Select, Switch, theme } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useId, type ComponentProps, type ReactNode, type Ref } from 'react';
import type { MessageKey } from '../i18n/en';
import { branchCalendarDateToUtc, formatBranchDate } from '../datetime/format';
import { useBranchClock, useMessages } from '../provider/use-ui';
import { useServerSearch } from './server-search';
import { NumberControl } from './number-stepper';

export function FieldChrome({
  id,
  labelKey,
  label,
  required,
  optional,
  showLegend,
  error,
  errorKey,
  errorId,
  children,
}: {
  id: string;
  labelKey?: MessageKey;
  /** A label that arrives as data, such as a level name from a country pack. */
  label?: string;
  required?: boolean;
  optional?: boolean;
  showLegend?: boolean;
  error?: string;
  errorKey?: MessageKey;
  errorId: string;
  children: ReactNode;
}) {
  const t = useMessages();
  const errorText = error ?? (errorKey ? t(errorKey) : undefined);
  return (
    <div className="lq-field">
      <label className="lq-field-label" htmlFor={id}>
        {label ?? (labelKey ? t(labelKey) : '')}
        {optional ? <span> {t('form.optional')}</span> : null}
        {required ? <span aria-hidden="true"> *</span> : null}
      </label>
      {showLegend ? <p className="lq-field-hint">{t('form.required.legend')}</p> : null}
      {children}
      {errorText ? (
        <p id={errorId} className="lq-field-error" role="alert">
          {errorText}
        </p>
      ) : null}
    </div>
  );
}

/** A value the user cannot change here: its label and plain text, with no box. */
export function ReadOnlyField({
  labelKey,
  value,
  locked = false,
}: {
  labelKey: MessageKey;
  value: string;
  /** Adds a lock, for a value that can never be changed. */
  locked?: boolean;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId}>
      <div
        id={labelId}
        style={{ color: token.colorTextSecondary, fontWeight: 'var(--lq-font-weight-label)' }}
      >
        {t(labelKey)}
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: token.marginXS,
          minHeight: token.controlHeight,
          color: token.colorText,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <span>{value}</span>
        {locked ? (
          <svg
            role="img"
            aria-label={t('form.locked')}
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            style={{ flex: 'none', color: token.colorTextSecondary }}
          >
            <rect
              x="3"
              y="7"
              width="10"
              height="7"
              rx="1.5"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        ) : null}
      </div>
    </div>
  );
}

/** A field's name: from the catalogue, or as data such as an attribute name from a pack, which wins. */
type FieldLabel =
  { labelKey: MessageKey; label?: string } | { labelKey?: MessageKey; label: string };

/** The value of `aria-describedby`: the ids of the lines that are shown. */
function describedByIds(...ids: (string | false | undefined)[]): string | undefined {
  return ids.filter(Boolean).join(' ') || undefined;
}

export type TextFieldProps = FieldLabel & TextFieldOptions;

interface TextFieldOptions {
  name: string;
  /** A unit shown inside the box at its end, such as "sq ft". */
  suffix?: string;
  /** The on-screen keyboard to offer, for digits or decimals. */
  inputMode?: 'text' | 'numeric' | 'decimal' | 'tel' | 'email';
  id?: string;
  value?: string;
  onChange?: (value: string) => void;
  onBlur?: () => void;
  inputRef?: Ref<HTMLInputElement>;
  required?: boolean;
  optional?: boolean;
  showLegend?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  error?: string;
  errorKey?: MessageKey;
  changed?: boolean;
  hint?: string;
  /** `password` uses Ant Design Input.Password. Omitted fields stay text. */
  type?: 'text' | 'password';
  /** For a password field, `current-password` when it asks for the password in use. */
  autoComplete?: 'new-password' | 'current-password';
  multiline?: boolean;
  /** The field finds or narrows, as in a search or filter row, so it is drawn filled, not outlined. */
  filter?: boolean;
}

export function TextField({
  labelKey,
  label,
  name,
  suffix,
  inputMode,
  id: idProp,
  value,
  onChange,
  onBlur,
  inputRef,
  required,
  optional,
  showLegend,
  disabled,
  readOnly,
  error,
  errorKey,
  changed,
  hint,
  type = 'text',
  autoComplete = 'new-password',
  multiline = false,
  filter = false,
}: TextFieldProps) {
  const generated = useId();
  const id = idProp ?? generated;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const t = useMessages();
  const invalid = Boolean(error || errorKey);
  const className = [
    invalid ? 'lq-field-invalid' : '',
    changed ? 'lq-changed' : '',
    multiline ? 'lq-field-wide' : '',
  ]
    .filter((item) => item.length > 0)
    .join(' ');
  const controlProps = {
    id,
    name,
    value,
    disabled,
    readOnly,
    // A value that cannot be changed here reads as filled, not as a box waiting for input; so does a
    // field that only finds or narrows.
    variant: readOnly || filter ? ('filled' as const) : ('outlined' as const),
    status: invalid ? ('error' as const) : ('' as const),
    'aria-required': required || undefined,
    'aria-invalid': invalid || undefined,
    'aria-readonly': readOnly || undefined,
    'aria-describedby': describedByIds(invalid && errorId, hint && hintId),
    ref: inputRef as never,
    inputMode,
    onBlur,
    onChange: (event: { target: { value: string } }) => onChange?.(event.target.value),
  };
  const control =
    type === 'password' ? (
      <Input.Password {...controlProps} autoComplete={autoComplete} />
    ) : multiline ? (
      <Input.TextArea {...controlProps} autoComplete="off" rows={4} />
    ) : (
      // Codes and names are business data: the browser must not offer what was typed elsewhere.
      <Input {...controlProps} suffix={suffix} autoComplete="off" />
    );
  return (
    <div className={className || undefined}>
      <FieldChrome
        id={id}
        labelKey={labelKey}
        label={label}
        required={required}
        optional={optional}
        showLegend={showLegend}
        error={error}
        errorKey={error ? undefined : errorKey}
        errorId={errorId}
      >
        {control}
      </FieldChrome>
      {changed ? <span className="lq-changed-label">{t('conflict.changed')}</span> : null}
      {hint ? (
        <p id={hintId} className="lq-field-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface NumberFieldProps {
  labelKey: MessageKey;
  name: string;
  id?: string;
  value?: number | null;
  onChange?: (value: number | null) => void;
  onBlur?: () => void;
  required?: boolean;
  optional?: boolean;
  readOnly?: boolean;
  error?: string;
  derived?: boolean;
  /** A line under the field, such as the allowed range. Tied to the input for screen readers. */
  hint?: string;
  /** Draws − and + buttons either side of the value, in place of the small arrows. */
  stepper?: boolean;
  min?: number;
  max?: number;
  step?: number;
  /** The unit, shown after the value. */
  unitKey?: MessageKey;
}

export function NumberField({
  labelKey,
  name,
  id: idProp,
  value,
  onChange,
  onBlur,
  required,
  optional,
  readOnly,
  error,
  derived,
  hint,
  stepper,
  unitKey,
  ...range
}: NumberFieldProps) {
  const t = useMessages();
  const generated = useId();
  const id = idProp ?? generated;
  const invalid = Boolean(error);
  const hintId = `${id}-hint`;
  const input: ComponentProps<typeof InputNumber> = {
    id,
    name,
    readOnly: derived || readOnly,
    status: invalid ? 'error' : '',
    'aria-invalid': invalid || undefined,
    'aria-required': required || undefined,
    'aria-describedby':
      [invalid ? `${id}-error` : '', hint ? hintId : ''].filter(Boolean).join(' ') || undefined,
    onBlur,
  };
  return (
    <FieldChrome
      id={id}
      labelKey={labelKey}
      required={required}
      optional={optional}
      error={error}
      errorId={`${id}-error`}
    >
      <NumberControl
        stepper={stepper}
        input={input}
        label={t(labelKey)}
        value={value}
        onChange={onChange}
        unit={unitKey ? t(unitKey) : undefined}
        {...range}
      />
      {hint ? (
        <p id={hintId} className="lq-field-hint">
          {hint}
        </p>
      ) : null}
      {derived ? <p>{t('form.number.derived')}</p> : null}
    </FieldChrome>
  );
}

export interface SwitchFieldProps {
  labelKey: MessageKey;
  id?: string;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  /** Shows the value and refuses a change; the switch stays focusable, as a read-only field does. */
  readOnly?: boolean;
  error?: string;
  /** A line under the label that says what turning it on does. Tied to the switch for screen readers. */
  hint?: string;
}

/** An on or off value with its label on the left and the switch on the right. */
export function SwitchField({
  labelKey,
  id: idProp,
  checked,
  onChange,
  disabled,
  readOnly,
  error,
  hint,
}: SwitchFieldProps) {
  const t = useMessages();
  const generated = useId();
  const id = idProp ?? generated;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : '', hint ? hintId : ''].filter(Boolean).join(' ');
  return (
    <div className="lq-field">
      <div className="lq-switch-field">
        <div className="lq-switch-text">
          <label className="lq-field-label lq-switch-label" htmlFor={id}>
            {t(labelKey)}
          </label>
          {hint ? (
            <p id={hintId} className="lq-field-hint lq-switch-hint">
              {hint}
            </p>
          ) : null}
        </div>
        <Switch
          id={id}
          checked={checked}
          disabled={disabled}
          onChange={(next) => {
            if (!readOnly) {
              onChange?.(next);
            }
          }}
          {...{
            'aria-readonly': readOnly || undefined,
            'aria-describedby': describedBy || undefined,
            'aria-invalid': error ? true : undefined,
          }}
        />
      </div>
      {error ? (
        <p id={errorId} className="lq-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface LookupOption {
  value: string;
  label: string;
}

export interface LookupSelectProps {
  labelKey?: MessageKey;
  /** A label that arrives as data, such as a level name from a country pack. Wins over `labelKey`. */
  label?: string;
  /** A line under the field. */
  hint?: string;
  /** Shown while nothing is chosen. */
  placeholder?: string;
  name: string;
  id?: string;
  value?: string;
  options: LookupOption[];
  loading?: boolean;
  /** Server search: `options` are what the server returned for the text. See `Select`. */
  onSearch?: (text: string) => void;
  hasMore?: boolean;
  onLoadMore?: () => void;
  required?: boolean;
  optional?: boolean;
  disabled?: boolean;
  error?: string;
  restrictedCount?: number;
  onChange?: (value: string) => void;
  onBlur?: () => void;
  /** The field finds or narrows, as in a search or filter row, so it is drawn filled, not outlined. */
  filter?: boolean;
}

export function LookupSelectNotes({
  hintId,
  hint,
  loading,
  restrictedCount,
  t,
}: {
  hintId: string;
  hint?: string;
  loading?: boolean;
  restrictedCount?: number;
  t: ReturnType<typeof useMessages>;
}) {
  return (
    <>
      {hint ? (
        <p id={hintId} className="lq-field-hint">
          {hint}
        </p>
      ) : null}
      {loading ? <p>{t('form.lookup.loading')}</p> : null}
      {restrictedCount ? <p>{t('form.lookup.restricted', { count: restrictedCount })}</p> : null}
    </>
  );
}

/** The field id, its hint id and the select's accessible name. */
export function useLookupNames(input: { idProp?: string; label?: string; labelKey?: MessageKey }) {
  const t = useMessages();
  const generated = useId();
  const id = input.idProp ?? generated;
  const ariaLabel = input.label ?? (input.labelKey ? t(input.labelKey) : undefined);
  return { id, hintId: `${id}-hint`, ariaLabel };
}

export function LookupSelect(props: LookupSelectProps) {
  const {
    labelKey,
    label,
    hint,
    placeholder,
    name,
    id: idProp,
    value,
    options,
    loading,
    required,
    optional,
    disabled,
    error,
    restrictedCount,
    onChange,
    onBlur,
    filter = false,
  } = props;
  const serverSearch = useServerSearch({ ...props, value: value || undefined });
  const t = useMessages();
  const { id, hintId, ariaLabel } = useLookupNames({ idProp, label, labelKey });
  const invalid = Boolean(error);
  return (
    <FieldChrome id={id} labelKey={labelKey} label={label} required={required} optional={optional} error={error} errorId={`${id}-error`}>
      <Select
        id={id}
        aria-label={ariaLabel}
        aria-describedby={describedByIds(invalid && `${id}-error`, hint && hintId)}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
        showSearch={{ optionFilterProp: 'label' }}
        variant={filter ? 'filled' : 'outlined'}
        loading={loading}
        disabled={disabled}
        status={invalid ? 'error' : ''}
        value={value || undefined}
        options={options}
        {...serverSearch?.props}
        style={{ width: '100%' }}
        onBlur={onBlur}
        onChange={(next) => {
          if (serverSearch?.takeLoadMore(next)) return;
          onChange?.(next);
        }}
      />
      <input type="hidden" name={name} value={value ?? ''} />
      <LookupSelectNotes hintId={hintId} hint={hint} loading={loading} restrictedCount={restrictedCount} t={t} />
    </FieldChrome>
  );
}

export interface ChoiceFieldProps {
  labelKey: MessageKey;
  name: string;
  id?: string;
  value: string;
  options: readonly LookupOption[];
  required?: boolean;
  optional?: boolean;
  disabled?: boolean;
  error?: string;
  hint?: string;
  onChange?: (value: string) => void;
}

/** A short fixed choice drawn as a segmented control: Own or Outside, Own, Lease or Rental. */
export function ChoiceField({
  labelKey,
  name,
  id: idProp,
  value,
  options,
  required,
  optional,
  disabled,
  error,
  hint,
  onChange,
}: ChoiceFieldProps) {
  const t = useMessages();
  const generated = useId();
  const id = idProp ?? generated;
  const invalid = Boolean(error);
  return (
    <FieldChrome
      id={id}
      labelKey={labelKey}
      required={required}
      optional={optional}
      error={error}
      errorId={`${id}-error`}
    >
      <Segmented
        id={id}
        aria-label={t(labelKey)}
        aria-invalid={invalid || undefined}
        className="lq-choice-field"
        disabled={disabled}
        value={value}
        options={options.map((item) => ({ value: item.value, label: item.label }))}
        onChange={(next) => onChange?.(String(next))}
      />
      <input type="hidden" name={name} value={value} />
      {hint ? <p className="lq-field-hint">{hint}</p> : null}
    </FieldChrome>
  );
}

export interface QuantityFieldProps {
  labelKey: MessageKey;
  name: string;
  id?: string;
  /** The amount as a decimal string. It is never turned into a number. */
  value: string;
  unitId: string;
  units: readonly LookupOption[];
  required?: boolean;
  readOnly?: boolean;
  error?: string;
  onChange?: (value: string) => void;
  onUnitChange?: (unitId: string) => void;
  onBlur?: () => void;
}

/** An amount and the unit it is counted in, side by side. A quantity always travels with its unit. */
export function QuantityField({
  labelKey,
  name,
  id: idProp,
  value,
  unitId,
  units,
  required,
  readOnly,
  error,
  onChange,
  onUnitChange,
  onBlur,
}: QuantityFieldProps) {
  const t = useMessages();
  const generated = useId();
  const id = idProp ?? generated;
  const errorId = `${id}-error`;
  const invalid = Boolean(error);
  return (
    <div className={invalid ? 'lq-field-invalid' : undefined}>
      <FieldChrome id={id} labelKey={labelKey} required={required} error={error} errorId={errorId}>
        <div className="lq-quantity-field">
          <Input
            id={id}
            name={name}
            value={value}
            readOnly={readOnly}
            inputMode="decimal"
            autoComplete="off"
            variant={readOnly ? 'filled' : 'outlined'}
            status={invalid ? 'error' : ''}
            aria-required={required || undefined}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errorId : undefined}
            onBlur={onBlur}
            onChange={(event) => onChange?.(event.target.value)}
          />
          <Select
            aria-label={t('form.quantity.unit', { label: t(labelKey) })}
            value={unitId || undefined}
            disabled={readOnly}
            status={invalid ? 'error' : ''}
            options={[...units]}
            onChange={(next) => onUnitChange?.(next)}
          />
        </div>
      </FieldChrome>
    </div>
  );
}

export interface DateFieldProps {
  labelKey: MessageKey;
  name: string;
  /** UTC instant. Displayed as a branch calendar date. */
  value?: string | null;
  onChange?: (utc: string | null) => void;
}

/**
 * Shown as `D MMM YYYY`, the same text `formatBranchDate` gives, and also typed as `YYYY-MM-DD`.
 * A string format, not a function: antd makes the input read-only when `format` is a function.
 */
const TYPED_DATE_FORMATS = ['D MMM YYYY', 'YYYY-MM-DD'];

export function DateField({ labelKey, name, value, onChange }: DateFieldProps) {
  const t = useMessages();
  const id = useId();
  const { timeZone, formatDate } = useBranchClock();
  const pickerValue: Dayjs | null = value ? dayjs(formatDate(value), 'D MMM YYYY') : null;
  return (
    <FieldChrome id={id} labelKey={labelKey} errorId={`${id}-error`}>
      <DatePicker
        id={id}
        value={pickerValue}
        format={TYPED_DATE_FORMATS}
        style={{ width: '100%' }}
        onChange={(next) => {
          if (!next) {
            onChange?.(null);
            return;
          }
          onChange?.(branchCalendarDateToUtc(next.year(), next.month() + 1, next.date(), timeZone));
        }}
      />
      <input type="hidden" name={name} value={value ?? ''} />
      {value ? (
        <p>
          {t('form.field.effectiveFrom')} {formatDate(value)}
        </p>
      ) : null}
    </FieldChrome>
  );
}

export type PlainDateFieldProps = FieldLabel & PlainDateFieldOptions;

interface PlainDateFieldOptions {
  name: string;
  id?: string;
  /** A business date, `YYYY-MM-DD`. It is never an instant and never shifts with a time zone. */
  value?: string;
  onChange?: (date: string | null) => void;
  required?: boolean;
  optional?: boolean;
  disabled?: boolean;
  error?: string;
}

const PLAIN_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `26 Oct 2026` for a plain date, through the same formatter as every other date. */
export function formatPlainDate(value: string): string {
  const match = PLAIN_DATE.exec(value);
  if (!match) {
    return value;
  }
  const [, year, month, day] = match;
  return formatBranchDate(
    branchCalendarDateToUtc(Number(year), Number(month), Number(day), 'UTC'),
    'UTC',
  );
}

export function PlainDateField({
  labelKey,
  label,
  name,
  id: idProp,
  value,
  onChange,
  required,
  optional,
  disabled,
  error,
}: PlainDateFieldProps) {
  const generated = useId();
  const id = idProp ?? generated;
  const invalid = Boolean(error);
  const pickerValue: Dayjs | null =
    value && PLAIN_DATE.test(value) ? dayjs(value, 'YYYY-MM-DD') : null;
  return (
    <FieldChrome
      id={id}
      labelKey={labelKey}
      label={label}
      required={required}
      optional={optional}
      error={error}
      errorId={`${id}-error`}
    >
      <DatePicker
        id={id}
        value={pickerValue}
        disabled={disabled}
        status={invalid ? 'error' : ''}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : undefined}
        aria-required={required || undefined}
        format={TYPED_DATE_FORMATS}
        style={{ width: '100%' }}
        onChange={(next) => onChange?.(next ? next.format('YYYY-MM-DD') : null)}
      />
      <input type="hidden" name={name} value={value ?? ''} />
    </FieldChrome>
  );
}

export function InheritedField({
  labelKey,
  captionKey = 'form.inherited.fromSection',
  value,
}: {
  labelKey: MessageKey;
  captionKey?: MessageKey;
  value: string;
}) {
  const t = useMessages();
  return (
    <p>
      <span>{t(labelKey)}</span>
      <strong>{value}</strong>
      <span>{t(captionKey)}</span>
    </p>
  );
}
