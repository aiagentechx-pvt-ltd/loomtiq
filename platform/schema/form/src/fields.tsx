import type { ComponentType } from 'react'
import { getByPointer, type CompileOptions, type SchemaError } from '@loomtiq/schema-core'
import { applyConditional } from './condition.js'
import { ReadOnlyValue } from './display.js'
import { LineItems } from './lines.js'
import type { FieldModel } from './model.js'
import { isVisible } from './values.js'
import { controlId, WidgetControl } from './widgets.js'
import type { FormAnnotation, HostDisplayProps, HostWidgetProps, LineCommit, LineCommitResult } from './types.js'

export function FieldBlock({
  field,
  pointer,
  record,
  errors,
  locale,
  disabled,
  widgets,
  displays,
  annotations,
  onAnnotationActivate,
  onLineCommit,
  generation,
  epoch,
  regExp,
  mode,
}: {
  field: FieldModel
  pointer: string
  record: unknown
  errors: readonly SchemaError[]
  locale?: string
  disabled?: boolean
  widgets?: Record<string, ComponentType<HostWidgetProps>>
  displays?: Record<string, ComponentType<HostDisplayProps>>
  annotations?: readonly FormAnnotation[]
  onAnnotationActivate?: (annotation: FormAnnotation) => void
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- a host callback may return nothing
  onLineCommit?: (commit: LineCommit) => void | Promise<LineCommitResult>
  generation?: number
  epoch?: number
  regExp?: CompileOptions['regExp']
  mode: 'edit' | 'submit'
}) {
  const shown = shownField(field, record, regExp)
  if (!shown) return null
  const id = controlId(pointer)
  const messages = shown.hideError ? [] : errors.filter((error) => error.pointer === pointer)
  const notes = (annotations ?? []).filter((item) => item.pointer === pointer)
  return (
    <div className={`lmtq-form-field lmtq-form-span-${shown.span}`} data-pointer={pointer} role={shown.readOnly ? 'group' : undefined} aria-labelledby={shown.readOnly && shown.showLabel ? `${id}-label` : undefined}>
      {shown.showLabel ? (
        shown.readOnly || shown.widget === 'radio' || shown.widget === 'checkboxes' || shown.kind === 'object' || shown.columns || shown.itemFields ? (
          <span id={`${id}-label`} className="lmtq-form-label">
            {shown.label}
            {marked(shown) ? <span aria-hidden="true"> *</span> : null}
          </span>
        ) : (
          <label id={`${id}-label`} htmlFor={id}>
            {shown.label}
            {marked(shown) ? <span aria-hidden="true"> *</span> : null}
          </label>
        )
      ) : null}
      {shown.description ? <p className="lmtq-form-help">{shown.description}</p> : null}
      {shown.markdownWarning ? <p className="lmtq-form-warning">Markdown is shown as plain text</p> : null}
      {shown.visibleIssue ? <p className="lmtq-form-error">{shown.visibleIssue}</p> : null}
      {shown.optionIssues.map((issue) => (
        <p key={issue} className="lmtq-form-error">
          {issue}
        </p>
      ))}
      {shown.kind === 'object' && shown.children ? (
        <fieldset className="lmtq-form-object">
          <legend className="lmtq-form-sr">{shown.label}</legend>
          {shown.children.map((child) => (
            <FieldBlock
              key={child.pointer}
              field={child}
              pointer={child.pointer}
              record={record}
              errors={errors}
              locale={locale}
              disabled={disabled}
              widgets={widgets}
              displays={displays}
              annotations={annotations}
              onAnnotationActivate={onAnnotationActivate}
              onLineCommit={onLineCommit}
              generation={generation}
              epoch={epoch}
              regExp={regExp}
              mode={mode}
            />
          ))}
        </fieldset>
      ) : shown.readOnly && !shown.columns ? (
        <ReadOnlyValue field={shown} value={valueAt(record, pointer)} record={record} locale={locale} displays={displays} />
      ) : shown.columns || shown.itemFields ? (
        <LineItems
          field={shown}
          record={record}
          errors={errors}
          locale={locale}
          disabled={disabled}
          widgets={widgets}
          displays={displays}
          annotations={annotations}
          onAnnotationActivate={onAnnotationActivate}
          onLineCommit={onLineCommit}
          generation={generation}
          epoch={epoch}
          mode={mode}
          regExp={regExp}
        />
      ) : (
        <WidgetControl field={shown} pointer={pointer} record={record} disabled={disabled} invalid={messages.length > 0} widgets={widgets} />
      )}
      {shown.widgetIssue ? <p className="lmtq-form-warning">{shown.widgetIssue}</p> : null}
      {shown.help ? (
        <p id={`${id}-help`} className="lmtq-form-help">
          {shown.help}
        </p>
      ) : null}
      {messages.length > 0 ? (
        <p id={`${id}-error`} className="lmtq-form-error">
          {messages.map((error) => error.message).join(' ')}
        </p>
      ) : (
        <p id={`${id}-error`} className="lmtq-form-sr"></p>
      )}
      {notes.map((note) => (
        <p key={note.text} className="lmtq-form-note">
          {note.text}
        </p>
      ))}
    </div>
  )
}

function shownField(field: FieldModel, record: unknown, regExp?: CompileOptions['regExp']): FieldModel | null {
  const shown = applyConditional(field, record, regExp)
  if (shown.hidden) return null
  if (!isVisible(shown.visibleWhen, record, Boolean(shown.visibleIssue))) return null
  return shown
}

function marked(shown: FieldModel): boolean {
  return shown.required && shown.showLabel && !shown.readOnly
}

/** True when a visible field in `fields` shows the required marker, so the form prints its legend. */
export function hasRequiredMarker(fields: readonly FieldModel[], record: unknown, regExp?: CompileOptions['regExp']): boolean {
  return fields.some((field) => {
    const shown = shownField(field, record, regExp)
    if (!shown) return false
    return marked(shown) || (shown.kind === 'object' && hasRequiredMarker(shown.children ?? [], record, regExp))
  })
}

function valueAt(record: unknown, pointer: string): unknown {
  const hit = getByPointer(record, pointer)
  return hit.found ? hit.value : undefined
}
