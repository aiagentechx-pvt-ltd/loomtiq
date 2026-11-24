import { useEffect, useRef, type ComponentType, type ReactNode } from 'react'
import { isDecimalText } from '@loomtiq/schema-core'
import { autoTone, safeHttpUrl } from '@loomtiq/schema-grid'
import type { FieldModel } from './model.js'
import { formatDecimalText, formatMoneyText } from './decimal.js'
import { decimals, formatDateValue, formatNumber, localeOf, resolveCurrency } from './format.js'
import { scalarText } from './plain.js'
import { LookupLabel } from './lookup-widget.js'
import type { HostDisplayProps } from './types.js'

const EMPTY = '\u2013'

export function ReadOnlyValue({
  field,
  value,
  record,
  locale,
  displays,
}: {
  field: FieldModel
  value: unknown
  record: unknown
  locale?: string
  displays?: Record<string, ComponentType<HostDisplayProps>>
}) {
  if (field.display === '') return <p className="lmtq-form-error">{field.displayIssue ?? 'Display is not available'}</p>
  const Host = field.hostDisplay ? displays?.[field.display] : undefined
  return (
    <div className="lmtq-form-readonly">
      {Host ? <Host value={value} schema={field.schema} locale={locale} /> : <DisplayBody field={field} value={value} record={record} locale={locale} />}
      <Lock />
      {field.displayIssue ? <p className="lmtq-form-warning">{field.displayIssue}</p> : null}
    </div>
  )
}

function DisplayBody({ field, value, record, locale }: { field: FieldModel; value: unknown; record: unknown; locale?: string }) {
  if (field.display === 'link') return <LinkValue value={value} />
  if (field.display === 'tag' || field.display === 'tags' || field.display === 'badge') return <Tags field={field} value={value} />
  if (field.display === 'confidence') return <Confidence field={field} value={value} />
  if (field.display === 'currency' || field.widget === 'money') return <MoneyValue field={field} value={value} record={record} locale={locale} />
  if (field.display === 'number') return <span className="lmtq-form-num">{numberText(value, locale, field)}</span>
  if (field.display === 'count') return <span>{Array.isArray(value) ? `${value.length}` : EMPTY}</span>
  if (field.display === 'date') return <span>{formatDateValue(value, field.dateStyle ?? 'medium')}</span>
  if (field.display === 'lookup') return <LookupLabel field={field} value={value} />
  const option = field.options.find((item) => Object.is(item.raw, value) || item.value === scalarText(value))
  const text = option?.label ?? scalar(value)
  if (!text) return <span className="lmtq-form-muted">{EMPTY}</span>
  return <span>{text}</span>
}

export function LinkValue({ value }: { value: unknown }) {
  const text = typeof value === 'string' ? value : scalar(value)
  const href = typeof value === 'string' ? safeHttpUrl(value) : null
  if (!href) return <span>{text}</span>
  return (
    <a className="lmtq-form-link" href={href} rel="noopener noreferrer" target="_blank">
      {text}
    </a>
  )
}

function Tags({ field, value }: { field: FieldModel; value: unknown }) {
  const items = Array.isArray(value) ? value : [value]
  const chips = items
    .filter((item) => !(item == null || (typeof item === 'string' && item.trim() === '')))
    .slice(0, 3)
  if (chips.length === 0) return <span className="lmtq-form-muted">{EMPTY}</span>
  const extra = Array.isArray(value) ? Math.max(0, value.length - 3) : 0
  return (
    <span className="lmtq-form-tags">
      {chips.map((item, index) => {
        const tone = toneFor(item, field)
        const text = labelFor(item, field)
        if (field.display === 'badge') {
          return (
            <span key={`${text}-${index}`} className={`lmtq-form-badge lmtq-form-tone-${tone}`}>
              <span className="lmtq-form-badge-dot" aria-hidden="true" />
              {text}
            </span>
          )
        }
        return (
          <span key={`${text}-${index}`} className={`lmtq-form-tag lmtq-form-tone-${tone}`}>
            {text}
          </span>
        )
      })}
      {extra > 0 ? <span className="lmtq-form-tag-more">+{extra}</span> : null}
    </span>
  )
}

function Confidence({ field, value }: { field: FieldModel; value: unknown }) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    return (
      <span className="lmtq-form-warn">
        <span aria-hidden="true">!</span> {scalar(value) || EMPTY} <span className="lmtq-form-sr">out of range</span>
      </span>
    )
  }
  const level = value < field.thresholds.low ? 'low' : value < field.thresholds.mid ? 'mid' : 'high'
  return (
    <span className="lmtq-form-confidence">
      <span className="lmtq-form-confidence-track" aria-hidden="true">
        <Bar ratio={value} className={`lmtq-form-confidence-bar lmtq-form-confidence-${level}`} />
      </span>
      <span>{`${Math.round(value * 100)}%`}</span>
    </span>
  )
}

function MoneyValue({ field, value, record, locale }: { field: FieldModel; value: unknown; record: unknown; locale?: string }) {
  const decimal = field.decimal
  if (!decimal || typeof value !== 'string' || !isDecimalText(value, decimal.scale, decimal.signed)) {
    return <span className="lmtq-form-error">Amount is not a decimal string</span>
  }
  const code = resolveCurrency(field, record)
  if (!code.ok) return <span className="lmtq-form-error">{code.message}</span>
  try {
    return <span className="lmtq-form-num">{formatMoneyText(localeOf(locale), code.code, value, decimal.scale)}</span>
  } catch {
    return <span className="lmtq-form-error">Unknown currency code</span>
  }
}

function Bar({ ratio, className }: { ratio: number; className: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    ref.current?.style.setProperty('width', `${Math.round(ratio * 100)}%`)
  }, [ratio])
  return <span ref={ref} className={className} />
}

function Lock() {
  return (
    <span className="lmtq-form-lock">
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <rect x="2" y="5" width="8" height="6" />
        <path d="M4 5V3.5a2 2 0 0 1 4 0V5" />
      </svg>
      <span className="lmtq-form-sr">read-only</span>
    </span>
  )
}

function toneFor(value: unknown, field: FieldModel): string {
  const text = scalar(value).trim().toLowerCase()
  for (const rule of field.tagRules) {
    if (String(rule.match).trim().toLowerCase() === text) return rule.tone
  }
  if (field.tagFallback === 'auto') return autoTone(scalar(value))
  return field.tagFallback
}

function labelFor(value: unknown, field: FieldModel): string {
  const text = scalar(value)
  const folded = text.trim().toLowerCase()
  for (const rule of field.tagRules) {
    if (rule.label && String(rule.match).trim().toLowerCase() === folded) return rule.label
  }
  return text
}

function fractionDigits(field: FieldModel): number | undefined {
  if (typeof field.decimals === 'number') return field.decimals
  if (typeof field.schema.multipleOf === 'number') return decimals(field.schema.multipleOf)
  return undefined
}

function numberText(value: unknown, locale: string | undefined, field: FieldModel): string {
  if (field.decimal) {
    const decimal = field.decimal
    return typeof value === 'string' && isDecimalText(value, decimal.scale, decimal.signed)
      ? formatDecimalText(localeOf(locale), value, decimal.scale)
      : 'Value is not a decimal string'
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return scalar(value)
  return formatNumber(localeOf(locale), fractionDigits(field), value)
}

function scalar(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

export function SizedCell({
  width,
  header,
  children,
}: {
  width?: number
  header?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLTableCellElement>(null)
  useEffect(() => {
    if (width === undefined) ref.current?.style.removeProperty('width')
    else ref.current?.style.setProperty('width', `${width}px`)
  }, [width])
  const Tag = header ? 'th' : 'td'
  return <Tag ref={ref}>{children}</Tag>
}
