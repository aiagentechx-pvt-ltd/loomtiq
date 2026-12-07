import { Checkbox, ColorPicker, DatePicker, Input, InputNumber, Radio, Select, Slider, Switch, TimePicker } from 'antd'
import type { ComponentType } from 'react'
import dayjs, { type Dayjs } from 'dayjs'
import type { FieldModel } from './model.js'
import { resolveCurrency } from './format.js'
import { scalarText } from './plain.js'
import { isDateTimeWidget, localDateTimeToOffset, offsetDateTimeToLocal } from './datetime.js'
import { useRecord } from './store.js'
import { controlToken, readPath } from './values.js'
import { DatasetLookup } from './lookup-widget.js'
import { useClientControl } from './client-control.js'
import { popupBody } from './theme.js'
import type { HostWidgetProps } from './types.js'

/**
 * Empty text removes the key (or uses `ui:emptyValue`). Numbers that do not
 * parse stay as text so schema type validation can reject them. An untouched
 * checkbox is absent until the user changes it.
 */
export function coerceValue(field: FieldModel, raw: unknown): unknown {
  if (typeof raw === 'string' && raw === '') {
    if (field.hasEmptyValue) return field.emptyValue
    return undefined
  }
  if (field.decimal) return raw
  if (isDateTimeWidget(field.widget) && typeof raw === 'string') return localDateTimeToOffset(raw)
  if (field.options.length > 0 && (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean')) {
    const match = field.options.find((option) => option.value === scalarText(raw))
    if (match) return match.raw
  }
  if (isNumeric(field)) {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined
    if (typeof raw !== 'string') return raw
    const value = Number(raw)
    if (!Number.isFinite(value)) return raw
    return value
  }
  return raw
}

function isNumeric(field: FieldModel): boolean {
  if (field.decimal) return false
  return field.kind === 'number' || field.kind === 'integer' || field.widget === 'money' || field.widget === 'updown' || field.widget === 'range'
}

export function controlId(pointer: string): string {
  return `f${controlToken(pointer)}`
}

export function WidgetControl({
  field,
  pointer,
  record,
  disabled,
  invalid,
  widgets,
  noteIds,
}: {
  field: FieldModel
  pointer: string
  record: unknown
  disabled?: boolean
  invalid?: boolean
  widgets?: Record<string, ComponentType<HostWidgetProps>>
  noteIds?: readonly string[]
}) {
  const { setPointer } = useRecord()
  const id = controlId(pointer)
  const described = joinDescribed(describedBy(id, field), noteIds)
  const ariaInvalid = invalid || field.blocked ? true : undefined
  const ariaRequired: true | undefined = field.required && !field.readOnly ? true : undefined
  const common = {
    id,
    'aria-invalid': ariaInvalid,
    'aria-required': ariaRequired,
    'aria-describedby': described,
    disabled: disabled || field.disabled || undefined,
    autoFocus: field.autofocus || undefined,
    autoComplete: field.autocomplete,
    placeholder: field.placeholder,
    status: (ariaInvalid ? 'error' : undefined) as 'error' | undefined,
  }
  const stored = readPath(record, pointer)
  function commit(raw: unknown) {
    setPointer(pointer, coerceValue(field, raw))
  }
  if (field.blocked) return <p className="lmtq-form-error">{field.blocked}</p>
  if (field.hostWidget) {
    const Host = widgets?.[field.widget]
    if (!Host) return <p className="lmtq-form-error">{`Widget "${field.widget}" is not available`}</p>
    return (
      <Host
        id={id}
        name={pointer}
        label={field.label}
        value={stored}
        onChange={(value) => setPointer(pointer, value)}
        readOnly={field.readOnly}
        disabled={Boolean(disabled || field.disabled)}
        required={field.required}
        schema={field.schema}
        placeholder={field.placeholder}
        invalid={Boolean(ariaInvalid)}
      />
    )
  }
  if (field.widget === 'textarea') {
    return <Input.TextArea {...common} rows={field.rows} value={textOf(stored)} onChange={(event) => commit(event.target.value)} />
  }
  if (field.widget === 'radio') {
    return <RadioGroup field={field} id={id} stored={stored} disabled={disabled} required={ariaRequired} described={described} invalid={ariaInvalid} onCommit={commit} />
  }
  if (field.widget === 'checkbox') {
    return (
      <Checkbox
        id={id}
        aria-invalid={ariaInvalid}
        aria-required={ariaRequired}
        aria-describedby={described}
        disabled={disabled || field.disabled || undefined}
        checked={stored === true}
        onChange={(event) => setPointer(pointer, event.target.checked)}
      />
    )
  }
  if (field.widget === 'switch') {
    return (
      <Switch
        id={id}
        aria-invalid={ariaInvalid}
        aria-describedby={described}
        disabled={disabled || field.disabled || undefined}
        checked={stored === true}
        onChange={(checked) => setPointer(pointer, checked)}
      />
    )
  }
  if (field.widget === 'select') {
    return <EnumSelect field={field} id={id} stored={stored} disabled={disabled} required={ariaRequired} described={described} invalid={ariaInvalid} onCommit={commit} />
  }
  if (field.widget === 'checkboxes') {
    return <CheckboxChoices field={field} id={id} stored={stored} disabled={disabled} onCommit={(raw) => setPointer(pointer, raw)} />
  }
  if (field.widget === 'range') {
    return <RangeControl field={field} common={common} stored={stored} disabled={disabled} onCommit={commit} />
  }
  if (field.widget === 'dataset-lookup') {
    return <DatasetLookup field={field} pointer={pointer} record={record} disabled={disabled} invalid={invalid} />
  }
  if (field.widget === 'color') return <ColorControl common={common} stored={stored} onCommit={commit} />
  if (field.widget === 'time') {
    return <TimeControl common={common} stored={stored} onCommit={commit} />
  }
  if (field.widget === 'date' || field.widget === 'alt-date' || isDateTimeWidget(field.widget)) {
    return <DateControl field={field} common={common} stored={stored} onCommit={commit} />
  }
  const type = inputType(field)
  if (field.decimal) {
    return (
      <span className="lmtq-form-control">
        <DecimalControl common={common} stored={stored} onCommit={commit} />
        {field.decimal.kind === 'money' ? <MoneyHint field={field} record={record} /> : null}
      </span>
    )
  }
  if (isNumeric(field)) {
    return (
      <span className="lmtq-form-control">
        <NumberControl field={field} common={common} stored={stored} onCommit={commit} />
        {field.widget === 'money' ? <MoneyHint field={field} record={record} /> : null}
      </span>
    )
  }
  return (
    <span className="lmtq-form-control">
      <Input {...common} type={type} value={textOf(stored)} onChange={(event) => commit(event.target.value)} {...altMarkerAttrs(field.widget)} />
    </span>
  )
}

type CommonProps = {
  id: string
  'aria-invalid': boolean | undefined
  'aria-required': true | undefined
  'aria-describedby': string | undefined
  disabled: boolean | undefined
  autoFocus: boolean | undefined
  autoComplete: string | undefined
  placeholder: string | undefined
  status: 'error' | undefined
}

function NumberControl({
  field,
  common,
  stored,
  onCommit,
}: {
  field: FieldModel
  common: CommonProps
  stored: unknown
  onCommit: (raw: unknown) => void
}) {
  const text = textOf(stored)
  return (
    <InputNumber
      {...common}
      stringMode
      inputMode="decimal"
      value={text === '' ? null : text}
      min={typeof field.schema.minimum === 'number' ? String(field.schema.minimum) : undefined}
      max={typeof field.schema.maximum === 'number' ? String(field.schema.maximum) : undefined}
      step={stepOf(field)}
      onChange={(value) => onCommit(value ?? '')}
    />
  )
}

/**
 * A decimal string is typed and pasted as text, so no step turns it into a number or rounds it.
 * The schema pattern rejects a value with more places than the scale.
 */
function DecimalControl({ common, stored, onCommit }: { common: CommonProps; stored: unknown; onCommit: (raw: unknown) => void }) {
  return <Input {...common} type="text" inputMode="decimal" value={textOf(stored)} onChange={(event) => onCommit(event.target.value)} />
}

function DateControl({
  field,
  common,
  stored,
  onCommit,
}: {
  field: FieldModel
  common: CommonProps
  stored: unknown
  onCommit: (raw: unknown) => void
}) {
  const dateTime = isDateTimeWidget(field.widget)
  const text = typeof stored === 'string' ? (dateTime ? offsetDateTimeToLocal(stored) : stored) : ''
  const parsed = text ? dayjs(text) : null
  const value = parsed && parsed.isValid() ? parsed : null
  return (
    <span className="lmtq-form-control" {...altMarkerAttrs(field.widget)}>
      <DatePicker
        id={common.id}
        aria-invalid={common['aria-invalid']}
        aria-required={common['aria-required']}
        aria-describedby={common['aria-describedby']}
        disabled={common.disabled}
        autoFocus={common.autoFocus}
        placeholder={common.placeholder}
        status={common.status}
        value={value}
        showTime={dateTime ? { format: 'HH:mm' } : undefined}
        format={dateTime ? 'YYYY-MM-DDTHH:mm' : 'YYYY-MM-DD'}
        getPopupContainer={popupBody}
        onChange={(next: Dayjs | null) => onCommit(next ? next.format(dateTime ? 'YYYY-MM-DDTHH:mm' : 'YYYY-MM-DD') : '')}
      />
    </span>
  )
}

function TimeControl({ common, stored, onCommit }: { common: CommonProps; stored: unknown; onCommit: (raw: unknown) => void }) {
  const parsed = clockOf(stored)
  const format = parsed?.seconds ? 'HH:mm:ss' : 'HH:mm'
  return (
    <TimePicker
      id={common.id}
      aria-invalid={common['aria-invalid']}
      aria-describedby={common['aria-describedby']}
      disabled={common.disabled}
      autoFocus={common.autoFocus}
      placeholder={common.placeholder}
      status={common.status}
      value={parsed?.value ?? null}
      format={format}
      getPopupContainer={popupBody}
      onChange={(next: Dayjs | null) => onCommit(next ? next.format(format) : '')}
    />
  )
}

/** HH:mm and HH:mm:ss. Seconds stay in the saved string when the stored value had them. */
function clockOf(stored: unknown): { value: Dayjs; seconds: boolean } | null {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(textOf(stored))
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  const second = match[3] === undefined ? 0 : Number(match[3])
  if (hour > 23 || minute > 59 || second > 59) return null
  return {
    value: dayjs().hour(hour).minute(minute).second(second).millisecond(0),
    seconds: match[3] !== undefined,
  }
}

function EnumSelect({
  field,
  id,
  stored,
  disabled,
  described,
  invalid,
  required,
  onCommit,
}: {
  field: FieldModel
  id: string
  stored: unknown
  disabled?: boolean
  described?: string
  invalid?: boolean
  required?: true
  onCommit: (raw: unknown) => void
}) {
  const live = useClientControl()
  const current = stored === undefined || stored === null || stored === '' ? undefined : scalarText(stored)
  const options = field.options.map((option) => ({ value: option.value, label: option.label, disabled: option.disabled }))
  if (current !== undefined && !options.some((option) => option.value === current)) options.unshift({ value: current, label: current, disabled: false })
  if (!live) {
    return (
      <select
        id={id}
        aria-invalid={invalid || undefined}
        aria-required={required}
        aria-describedby={described}
        disabled={disabled || field.disabled || undefined}
        value={current ?? ''}
        onChange={(event) => onCommit(event.target.value)}
      >
        <option value=""></option>
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
    )
  }
  return (
    <Select
      id={id}
      aria-invalid={invalid || undefined}
      aria-required={required}
      aria-describedby={described}
      disabled={disabled || field.disabled || undefined}
      value={current}
      allowClear
      placeholder=""
      options={options}
      getPopupContainer={popupBody}
      onChange={(value) => onCommit(value ?? '')}
    />
  )
}

function CheckboxChoices({
  field,
  id,
  stored,
  disabled,
  onCommit,
}: {
  field: FieldModel
  id: string
  stored: unknown
  disabled?: boolean
  onCommit: (raw: unknown) => void
}) {
  const current = Array.isArray(stored) ? stored.map((item) => scalarText(item)) : []
  return (
    <Checkbox.Group
      className="lmtq-form-choices"
      aria-labelledby={`${id}-label`}
      value={current}
      disabled={disabled || field.disabled || undefined}
      onChange={(list) => onCommit(mergeChecks(stored, list.map((item) => String(item)), field.options))}
    >
      {field.options.map((option) => (
        <Checkbox key={option.value} value={option.value} disabled={option.disabled}>
          {option.label}
        </Checkbox>
      ))}
    </Checkbox.Group>
  )
}

function RangeControl({
  field,
  common,
  stored,
  disabled,
  onCommit,
}: {
  field: FieldModel
  common: CommonProps
  stored: unknown
  disabled?: boolean
  onCommit: (raw: unknown) => void
}) {
  const min = numberAttr(field.schema.minimum)
  const max = numberAttr(field.schema.maximum)
  const step = stepOf(field)
  const live = useClientControl()
  const bounded = live && min !== undefined && max !== undefined && step !== undefined
  if (!bounded) {
    return (
      <input
        id={common.id}
        aria-invalid={common['aria-invalid']}
        aria-describedby={common['aria-describedby']}
        disabled={disabled || common.disabled}
        type="range"
        min={min}
        max={max}
        step={step}
        value={textOf(stored)}
        onChange={(event) => onCommit(event.target.value)}
      />
    )
  }
  const numeric = rangeValue(stored)
  const unset = numeric === undefined
  const notSet = () => 'Not set'
  return (
    <span className="lmtq-form-control">
      {unset ? <span className="lmtq-form-muted">Not set</span> : null}
      <Slider
        id={common.id}
        aria-invalid={common['aria-invalid']}
        aria-describedby={common['aria-describedby']}
        disabled={disabled || common.disabled}
        min={min}
        max={max}
        step={step}
        value={numeric ?? min}
        ariaValueTextFormatterForHandle={unset ? notSet : undefined}
        tooltip={unset ? { formatter: notSet } : undefined}
        onChange={(value) => onCommit(value)}
      />
    </span>
  )
}

function rangeValue(stored: unknown): number | undefined {
  if (typeof stored === 'number') return Number.isFinite(stored) ? stored : undefined
  if (typeof stored !== 'string' || stored.trim() === '') return undefined
  const value = Number(stored)
  return Number.isFinite(value) ? value : undefined
}

function mergeChecks(stored: unknown, picked: readonly string[], options: { value: string; raw: unknown }[]): unknown[] {
  const known = new Set(options.map((option) => option.value))
  const chosen = new Set(picked)
  const next: unknown[] = []
  const seen = new Set<string>()
  if (Array.isArray(stored)) {
    for (const item of stored) {
      const text = scalarText(item)
      if (!known.has(text)) {
        next.push(item)
        continue
      }
      if (chosen.has(text) && !seen.has(text)) {
        next.push(options.find((option) => option.value === text)?.raw ?? item)
        seen.add(text)
      }
    }
  }
  for (const text of picked) {
    if (seen.has(text) || !known.has(text)) continue
    next.push(options.find((option) => option.value === text)?.raw ?? text)
    seen.add(text)
  }
  return next
}

function ColorControl({
  common,
  stored,
  onCommit,
}: {
  common: CommonProps
  stored: unknown
  onCommit: (raw: unknown) => void
}) {
  const live = useClientControl()
  const hex = typeof stored === 'string' && /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(stored) ? stored : undefined
  return (
    <span className="lmtq-form-control">
      {live ? (
        <ColorPicker
          disabled={common.disabled}
          value={hex}
          format="hex"
          onChange={(color) => {
            const next = colorCommitText(stored, color)
            if (next !== stored) onCommit(next)
          }}
        />
      ) : (
        <input {...common} aria-required={undefined} type="color" value={hex ?? '#000000'} onChange={(event) => onCommit(event.target.value)} />
      )}
      {hex ? null : <span className="lmtq-form-muted">No color selected</span>}
      {typeof stored === 'string' && stored.length > 0 && hex === undefined ? (
        <span className="lmtq-form-error">Color must be a hex value</span>
      ) : null}
    </span>
  )
}

function RadioGroup({
  field,
  id,
  stored,
  disabled,
  described,
  invalid,
  required,
  onCommit,
}: {
  field: FieldModel
  id: string
  stored: unknown
  disabled?: boolean
  described?: string
  invalid?: boolean
  required?: true
  onCommit: (raw: unknown) => void
}) {
  const current = stored === undefined || stored === null ? undefined : scalarText(stored)
  return (
    <Radio.Group
      id={id}
      className="lmtq-form-choices"
      aria-labelledby={`${id}-label`}
      aria-describedby={described}
      aria-invalid={invalid || undefined}
      aria-required={required}
      disabled={disabled || field.disabled || undefined}
      value={current}
      onChange={(event) => onCommit(event.target.value)}
    >
      {field.options.map((option) => (
        <Radio key={option.value} value={option.value} disabled={option.disabled}>
          {option.label}
        </Radio>
      ))}
    </Radio.Group>
  )
}

function MoneyHint({ field, record }: { field: FieldModel; record: unknown }) {
  const code = resolveCurrency(field, record)
  if (!code.ok) return <span className="lmtq-form-error">{code.message}</span>
  return <span className="lmtq-form-muted">{code.code}</span>
}

/** Bundlers replace `process.env.NODE_ENV`. `typeof process` keeps an unbundled dist from throwing when `process` is missing. */
declare const process: { env: { NODE_ENV?: string } }

/**
 * Dev-only marker. Returning the attribute from this ternary lets a production
 * bundler delete the string. `typeof process` is first so the dist does not
 * read `process` when that global is missing.
 */
function altMarkerAttrs(widget: string): { 'data-lmtq-alt': 'date' } | Record<string, never> {
  return typeof process !== 'undefined' &&
    process.env.NODE_ENV !== 'production' &&
    (widget === 'alt-date' || widget === 'alt-datetime')
    ? { 'data-lmtq-alt': 'date' }
    : {}
}

function inputType(field: FieldModel): string {
  if (field.inputType) return field.inputType
  if (field.widget === 'password') return 'password'
  if (field.widget === 'email') return 'email'
  if (field.widget === 'uri') return 'url'
  return 'text'
}

/**
 * Step follows the schema: `multipleOf` when present, otherwise 1 for integers.
 * updown, range and money without `multipleOf` use an unrestricted step.
 */
function stepOf(field: FieldModel): number | undefined {
  if (typeof field.schema.multipleOf === 'number') return field.schema.multipleOf
  if (field.kind === 'integer') return 1
  return undefined
}

function numberAttr(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined
}

function describedBy(id: string, field: FieldModel): string | undefined {
  const ids = []
  if (field.help || field.description) ids.push(`${id}-help`)
  if (!field.hideError) ids.push(`${id}-error`)
  return ids.length > 0 ? ids.join(' ') : undefined
}

function joinDescribed(base: string | undefined, extra: readonly string[] | undefined): string | undefined {
  const ids: string[] = []
  if (base) ids.push(base)
  if (extra) {
    for (const id of extra) if (id) ids.push(id)
  }
  return ids.length > 0 ? ids.join(' ') : undefined
}

function textOf(value: unknown): string {
  return scalarText(value)
}

/** Opaque picks stay 6-digit hex. The stored spelling is kept when it is the same colour. Alpha is emitted only when the pick has alpha. */
export function colorCommitText(stored: unknown, picked: { toHexString: () => string; toRgb: () => { a: number } }): string {
  const hex = picked.toHexString().toLowerCase()
  const next = picked.toRgb().a < 1 ? hex : hex.slice(0, 7)
  if (typeof stored === 'string' && canonicalHex(stored) !== '' && canonicalHex(stored) === canonicalHex(next)) return stored
  return next
}

function canonicalHex(value: string): string {
  if (!/^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value)) return ''
  const body = value.slice(1).toLowerCase()
  const full = body.length <= 4 ? [...body].map((char) => char + char).join('') : body
  return full.length === 8 && full.slice(6) === 'ff' ? full.slice(0, 6) : full
}
