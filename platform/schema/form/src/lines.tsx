import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type ComponentType, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { SchemaButton } from './antd-button.js'
import { useVirtualizer } from '@tanstack/react-virtual'
import { deepEqual, LIMITS, type CompileOptions, type SchemaError } from '@loomtiq/schema-core'
import { ReadOnlyValue, SizedCell } from './display.js'
import { extremeOf, formatMoneyText, multiplyExact, operandOf, padToScale, sumExact } from './decimal.js'
import { resolveCurrency, rowErrorCount, rowErrorLabel, localeOf } from './format.js'
import { changedPointers, duplicateLineKeys, lineCellErrors, lineRowKey, lineSlot } from './line-commit.js'
import { LineNotes } from './line-notes.js'
import type { ComputedModel, FieldModel, LineColumnModel } from './model.js'
import { isRecord, plainCopy, readOwn } from './plain.js'
import { schemaDefaults } from './defaults.js'
import { useRecord } from './store.js'
import { controlId, WidgetControl } from './widgets.js'
import { columnSchema, previewSheet, type SheetPreview } from './sheet.js'
import { concretePointer, readPath } from './values.js'
import type { FormAnnotation, HostDisplayProps, HostWidgetProps, LineCommitResult } from './types.js'

let rowSerial = 0

function nextRowId(): string {
  rowSerial += 1
  return `row-${rowSerial}`
}

export function LineItems({
  field,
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
  mode,
  regExp,
}: {
  field: FieldModel
  record: unknown
  errors: readonly SchemaError[]
  locale?: string
  disabled?: boolean
  widgets?: Record<string, ComponentType<HostWidgetProps>>
  displays?: Record<string, ComponentType<HostDisplayProps>>
  annotations?: readonly FormAnnotation[]
  onAnnotationActivate?: (annotation: FormAnnotation) => void
  onLineCommit?: (commit: {
    pointer: string
    index: number
    rowKey: string
    rowVersion?: unknown
    value: Record<string, unknown>
    changed: string[]
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- a host callback may return nothing
  }) => void | Promise<LineCommitResult>
  generation?: number
  epoch?: number
  mode?: 'edit' | 'submit'
  regExp?: CompileOptions['regExp']
}) {
  const { setPointer, registerLine, readRecord } = useRecord()
  const rows = readRows(readPath(record, field.pointer))
  const ids = useRef<string[]>([])
  if (ids.current.length === 0 && rows.length > 0) ids.current = rows.map(() => nextRowId())
  const [undo, setUndo] = useState<{ index: number; row: unknown; id: string }[]>([])
  const [rowState, setRowState] = useState<Record<string, RowCommitState>>({})
  const baseline = useRef(new Map<string, unknown>())
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const commitRef = useRef(onLineCommit)
  commitRef.current = onLineCommit
  const inflight = useRef(new Set<string>())
  const reloadRef = useRef(0)
  const [preview, setPreview] = useState<SheetPreview | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const sheetToken = useRef(0)
  const sheet = mode === 'submit'
  const scrollRef = useRef<HTMLDivElement>(null)
  const prior = useRef(new Map<string, unknown>())
  const count = rows.length
  const virtual = count > 100
  const columns: LineColumnModel[] =
    field.columns ?? (field.itemFields ?? []).map((cell) => ({ field: cell.name, label: cell.label, cell }))
  const rowErrors = rowErrorCount(errors, field.pointer)
  const atMax = typeof field.maxItems === 'number' && count >= field.maxItems
  const atMin = typeof field.minItems === 'number' && count <= field.minItems
  const virtualizer = useVirtualizer({
    count: virtual ? count : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 52,
    overscan: 4,
  })
  useEffect(() => registerLine(field.pointer, (index) => virtualizer.scrollToIndex(index, { align: 'center' })), [field.pointer, registerLine, virtualizer])
  useLayoutEffect(() => {
    // Host reload only. `record` here is that render's value; a keystroke must not bump the token.
    reloadRef.current += 1
    ids.current = readRows(readPath(record, field.pointer)).map(() => nextRowId())
    baseline.current.clear()
    inflight.current.clear()
    setUndo([])
    setRowState({})
  }, [generation, epoch])
  for (let index = 0; index < rows.length; index += 1) {
    const rowId = ids.current[index]
    if (!rowId || baseline.current.has(rowId)) continue
    baseline.current.set(rowId, plainCopy(rows[index]))
  }

  function commit(next: unknown[]) {
    setPointer(field.pointer, next)
  }

  function liveLineRows(): unknown[] {
    return readRows(readPath(readRecord(), field.pointer))
  }

  function reloadSuperseded(startedAt: number): boolean {
    return startedAt !== reloadRef.current
  }

  const sheetColumns = (field.columns ?? []).flatMap((column) => {
    if (!column.cell || column.issue) return []
    return [{ name: column.field, label: column.label, schema: column.cell.schema, readOnly: column.cell.readOnly }]
  })

  async function runSheet(text: string, delimiter: '\t' | ',') {
    const itemSchema = columnSchema(field.schema)
    if (!itemSchema) {
      setPreview({ ok: false, rows: [], errors: [{ row: 0, field: '', keyword: 'schema', message: 'This sheet could not be checked', value: '' }] })
      return
    }
    const token = sheetToken.current + 1
    sheetToken.current = token
    const result = await previewSheet({
      text,
      delimiter,
      columns: sheetColumns,
      itemSchema,
      existingCount: rows.length,
      maxItems: field.maxItems,
      regExp,
    })
    if (token !== sheetToken.current) return
    setPreview(result)
  }

  function onPaste(event: ClipboardEvent<HTMLDivElement>) {
    if (!sheet || disabled) return
    const text = event.clipboardData.getData('text/plain')
    if (!text.includes('\n') && !text.includes('\t')) return
    event.preventDefault()
    void runSheet(text, text.includes('\t') ? '\t' : ',')
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > LIMITS.maxRecordBytes) {
      setPreview({ ok: false, rows: [], errors: [{ row: 0, field: '', keyword: 'limit', message: 'Sheet is too large', value: '' }] })
      return
    }
    void file.text().then((text) => runSheet(text, ','))
  }

  function addSheet() {
    if (!preview?.ok || preview.rows.length === 0) return
    for (let index = 0; index < preview.rows.length; index += 1) ids.current.push(nextRowId())
    commit([...rows, ...preview.rows])
    setPreview(null)
  }

  function addRow() {
    const item = schemaDefaults(field.schema.items)
    ids.current.push(nextRowId())
    commit([...rows, isRecord(item) ? item : {}])
  }

  function removeRow(index: number) {
    const id = ids.current[index] ?? nextRowId()
    ids.current.splice(index, 1)
    setUndo((stack) => [...stack, { index, row: rows[index], id }])
    commit(rows.filter((_, rowIndex) => rowIndex !== index))
  }

  function undoRemove() {
    const last = undo.at(-1)
    if (!last) return
    const next = [...rows]
    next.splice(last.index, 0, last.row)
    ids.current.splice(last.index, 0, last.id)
    setUndo((stack) => stack.slice(0, -1))
    commit(next)
  }

  function move(index: number, delta: number) {
    const target = index + delta
    const next = [...rows]
    const [row] = next.splice(index, 1)
    next.splice(target, 0, row)
    const [id] = ids.current.splice(index, 1)
    ids.current.splice(target, 0, id ?? nextRowId())
    commit(next)
  }

  function reportLineFailure(rowId: string, failure: { errors?: readonly SchemaError[]; message?: string }) {
    setRowState((current) => ({
      ...current,
      [rowId]: { phase: 'failed', message: failure.message, errors: failure.errors ?? [] },
    }))
  }

  function revertRow(rowId: string, index: number) {
    const indexNow = ids.current.indexOf(rowId)
    const at = indexNow < 0 ? index : indexNow
    const next = [...liveLineRows()]
    if (at >= 0 && at < next.length) next[at] = plainCopy(baseline.current.get(rowId))
    commit(next)
    setRowState((current) => ({ ...current, [rowId]: { phase: 'clean' } }))
  }

  function discardRow(index: number) {
    const rowId = ids.current[index]
    if (!rowId) return
    revertRow(rowId, index)
  }

  async function saveRow(index: number) {
    const save = commitRef.current
    const rowId = ids.current[index]
    const rowPointer = field.lineIdentity?.rowKey
    if (!save || !rowId || !rowPointer || inflight.current.has(rowId)) return
    const row = rowsRef.current[index]
    if (!isRecord(row)) {
      reportLineFailure(rowId, { message: 'This row is not an object' })
      return
    }
    const rowKey = lineRowKey(row, rowPointer)
    if (!rowKey || duplicateLineKeys(rowsRef.current, rowPointer).has(rowKey)) return
    const versionPointer = field.lineIdentity?.rowVersion
    const sent = plainCopy(row) as Record<string, unknown>
    const startedAt = reloadRef.current
    inflight.current.add(rowId)
    setRowState((current) => ({ ...current, [rowId]: { phase: 'saving' } }))
    // eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- a host callback may return nothing
    let outcome: LineCommitResult | void
    try {
      outcome = await save({
        pointer: field.pointer,
        index,
        rowKey,
        ...(versionPointer ? { rowVersion: readPath(row, versionPointer) } : {}),
        value: sent,
        changed: changedPointers(baseline.current.get(rowId), sent),
      })
    } catch {
      inflight.current.delete(rowId)
      if (reloadSuperseded(startedAt)) return
      if (lineSlot(liveLineRows(), rowPointer, rowKey) < 0) return
      reportLineFailure(rowId, { message: 'This row could not be saved' })
      return
    }
    inflight.current.delete(rowId)
    if (reloadSuperseded(startedAt)) return
    if (outcome && outcome.ok === false) {
      reportLineFailure(rowId, outcome)
      return
    }
    const replacement = outcome && outcome.ok ? outcome.row : undefined
    if (replacement !== undefined && !isRecord(replacement)) {
      reportLineFailure(rowId, { message: 'The saved row was not an object' })
      return
    }
    const stored = replacement === undefined ? sent : plainCopy(replacement)
    if (replacement !== undefined) {
      const rowsNow = liveLineRows()
      const indexNow = lineSlot(rowsNow, rowPointer, rowKey)
      if (indexNow < 0) return
      baseline.current.set(rowId, plainCopy(stored))
      const next = [...rowsNow]
      next[indexNow] = plainCopy(replacement)
      commit(next)
    } else {
      baseline.current.set(rowId, plainCopy(stored))
    }
    setRowState((current) => ({ ...current, [rowId]: { phase: 'saved' } }))
  }

  const virtualItems = virtual ? virtualizer.getVirtualItems() : []
  const indexes = virtual ? virtualItems.map((item) => item.index) : rows.map((_, index) => index)
  const paddingTop = virtualItems[0]?.start ?? 0
  const lastVirtual = virtualItems[virtualItems.length - 1]
  const paddingBottom = lastVirtual ? virtualizer.getTotalSize() - lastVirtual.end : 0
  const columnCount = columns.length + (field.computed?.length ?? 0) + 1
  const keyPointer = onLineCommit ? field.lineIdentity?.rowKey : undefined
  const duplicates = keyPointer ? duplicateLineKeys(rows, keyPointer) : new Set<string>()

  return (
    <div className="lmtq-form-lines" data-pointer={field.pointer} onPaste={onPaste}>
      {rowErrors > 0 ? <p className="lmtq-form-error">{rowErrorLabel(rowErrors)}</p> : null}
      {onLineCommit && !keyPointer ? <p className="lmtq-form-error">This line grid has no rowKey, so a row cannot be saved</p> : null}
      <div
        className={virtual ? 'lmtq-form-lines-scroll lmtq-form-lines-virtual' : 'lmtq-form-lines-scroll'}
        ref={scrollRef}
        onKeyDown={(event) => onGridKey(event, prior.current, setPointer)}
        onFocus={(event) => remember(event, prior.current, record)}
      >
        <table>
          <thead>
            <tr>
              {columns.map((column) => (
                <SizedCell key={column.field} header width={column.width}>
                  {column.label}
                </SizedCell>
              ))}
              {field.computed?.map((column) => (
                <th key={column.id}>{column.label}</th>
              ))}
              <th className="lmtq-form-sr">Actions</th>
            </tr>
          </thead>
          <tbody>
            {paddingTop > 0 ? (
              <tr aria-hidden="true">
                <VirtualSpacer height={paddingTop} colSpan={columnCount} />
              </tr>
            ) : null}
            {indexes.map((index) => {
              const row = rows[index]
              const rowId = ids.current[index] ?? `row-missing-${index}`
              const state = rowState[rowId]
              const dirty = baseline.current.has(rowId) && !deepEqual(baseline.current.get(rowId), row)
              const phase = rowPhase(state, dirty)
              const rowKey = keyPointer ? lineRowKey(row, keyPointer) : null
              const keyIssue = keyIssueText(keyPointer, rowKey, duplicates)
              const cellErrors = phase === 'failed' ? [...errors, ...lineCellErrors(state?.errors ?? [], field.pointer, index)] : errors
              return (
                <tr key={rowId} data-row-id={rowId} data-row-phase={onLineCommit ? phase : undefined}>
                  {columns.map((column) => (
                    <SizedCell key={column.field} width={column.width}>
                      <LineCell
                        column={column}
                        row={row}
                        index={index}
                        record={record}
                        errors={cellErrors}
                        locale={locale}
                        disabled={disabled || phase === 'saving'}
                        widgets={widgets}
                        displays={displays}
                        annotations={annotations}
                        onAnnotationActivate={onAnnotationActivate}
                      />
                    </SizedCell>
                  ))}
                  {field.computed?.map((column) => (
                    <td key={column.id}>
                      <ComputedValue column={column} columns={columns} row={row} record={record} locale={locale} />
                    </td>
                  ))}
                  <td>
                    {field.orderable ? (
                      <>
                        <SchemaButton type="button" onClick={() => move(index, -1)} disabled={disabled || index === 0}>
                          Move up
                        </SchemaButton>
                        <SchemaButton type="button" onClick={() => move(index, 1)} disabled={disabled || index === count - 1}>
                          Move down
                        </SchemaButton>
                      </>
                    ) : null}
                    <SchemaButton type="button" onClick={() => removeRow(index)} disabled={disabled || !field.removable || atMin}>
                      Remove
                    </SchemaButton>
                    {keyPointer ? (
                      <>
                        <SchemaButton
                          type="button"
                          aria-label={`Save row ${rowKey ?? index + 1}`}
                          onClick={() => void saveRow(index)}
                          disabled={disabled || phase === 'saving' || keyIssue !== undefined || (!dirty && phase !== 'failed')}
                        >
                          Save
                        </SchemaButton>
                        <SchemaButton
                          type="button"
                          aria-label={`Discard row ${rowKey ?? index + 1}`}
                          onClick={() => discardRow(index)}
                          disabled={disabled || phase === 'saving' || !dirty}
                        >
                          Discard
                        </SchemaButton>
                      </>
                    ) : null}
                    {onLineCommit ? <RowStatus phase={phase} message={state?.message} /> : null}
                    {keyIssue ? <p className="lmtq-form-error">{keyIssue}</p> : null}
                  </td>
                </tr>
              )
            })}
            {paddingBottom > 0 ? (
              <tr aria-hidden="true">
                <VirtualSpacer height={paddingBottom} colSpan={columnCount} />
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {field.totals && field.totals.length > 0 ? (
        <div className="lmtq-form-totals">
          {field.totals.map((total) => (
            <p key={`${total.op}-${total.column}`}>
              {total.label}: {totalText(total.op, total.column, field, rows)}
            </p>
          ))}
        </div>
      ) : null}
      {sheet ? (
        <div className="lmtq-form-line-actions">
          <p className="lmtq-form-help">
            Paste tab-separated rows or import a CSV. Rows are checked before they are added. A sheet with an error is not added. Values that look like formulas stay text.
          </p>
          <SchemaButton type="button" onClick={() => fileRef.current?.click()} disabled={disabled || !field.addable || atMax}>
            Import CSV
          </SchemaButton>
          <input ref={fileRef} className="lmtq-form-sr" tabIndex={-1} type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={onFile} />
          {preview && !preview.ok ? (
            <ul role="alert">
              {preview.errors.map((error, index) => (
                <li key={`${error.row}-${error.field}-${index}`}>{error.message}</li>
              ))}
            </ul>
          ) : null}
          {preview?.ok && preview.rows.length > 0 ? (
            <>
              <p role="status">{preview.rows.length} rows ready</p>
              <SchemaButton type="button" onClick={addSheet}>
                Add rows
              </SchemaButton>
              <SchemaButton type="button" onClick={() => setPreview(null)}>
                Cancel sheet
              </SchemaButton>
            </>
          ) : null}
        </div>
      ) : null}
      <div className="lmtq-form-line-actions">
        <SchemaButton type="button" onClick={addRow} disabled={disabled || !field.addable || atMax}>
          Add row
        </SchemaButton>
        {undo.length > 0 ? (
          <SchemaButton type="button" onClick={undoRemove}>
            Undo remove
          </SchemaButton>
        ) : null}
      </div>
    </div>
  )
}

function VirtualSpacer({ height, colSpan }: { height: number; colSpan: number }) {
  const ref = useRef<HTMLTableCellElement>(null)
  useLayoutEffect(() => {
    ref.current?.style.setProperty('height', `${height}px`)
  }, [height])
  return <td ref={ref} colSpan={colSpan} />
}

function LineCell({
  column,
  row,
  index,
  record,
  errors,
  locale,
  disabled,
  widgets,
  displays,
  annotations,
  onAnnotationActivate,
}: {
  column: LineColumnModel
  row: unknown
  index: number
  record: unknown
  errors: readonly SchemaError[]
  locale?: string
  disabled?: boolean
  widgets?: Record<string, ComponentType<HostWidgetProps>>
  displays?: Record<string, ComponentType<HostDisplayProps>>
  annotations?: readonly FormAnnotation[]
  onAnnotationActivate?: (annotation: FormAnnotation) => void
}) {
  if (!column.cell) return <span className="lmtq-form-error">{column.issue ?? 'Unknown column'}</span>
  const pointer = concretePointer(column.cell.pointer, index)
  const messages = errors.filter((error) => error.pointer === pointer).map((error) => error.message)
  const message = messages.length > 0 ? messages.join(' ') : undefined
  const value = isRecord(row) ? readOwn(row, column.field) : undefined
  const cellId = controlId(pointer)
  const notes = (annotations ?? []).filter((item) => item.pointer === pointer)
  const noteIds = notes.map((_, noteIndex) => `${cellId}-note-${noteIndex}`)
  const describedNotes = column.cell.readOnly && noteIds.length > 0 ? noteIds.join(' ') : undefined
  return (
    <div data-pointer={pointer} aria-describedby={describedNotes}>
      {column.issue ? <p className="lmtq-form-error">{column.issue}</p> : null}
      {column.cell.readOnly ? (
        <ReadOnlyValue
          field={{ ...column.cell, display: column.display ?? column.cell.display }}
          value={value}
          record={record}
          locale={locale}
          displays={displays}
        />
      ) : (
        <>
          <label className="lmtq-form-sr" htmlFor={cellId}>
            {column.cell.label}
          </label>
          <WidgetControl
            field={column.cell}
            pointer={pointer}
            record={record}
            disabled={disabled}
            invalid={Boolean(message)}
            widgets={widgets}
            noteIds={noteIds}
          />
        </>
      )}
      {column.cell.hideError ? null : (
        <p id={`${cellId}-error`} className={message ? 'lmtq-form-error' : 'lmtq-form-sr'}>
          {message ?? ''}
        </p>
      )}
      <LineNotes notes={notes} ids={noteIds} onActivate={onAnnotationActivate} />
    </div>
  )
}

function ComputedValue({
  column,
  columns,
  row,
  record,
  locale,
}: {
  column: ComputedModel
  columns: LineColumnModel[]
  row: unknown
  record: unknown
  locale?: string
}) {
  if (column.issue) return <span className="lmtq-form-error">{column.issue}</span>
  const amount = multiply(row, column)
  if (amount === undefined) return <span className="lmtq-form-muted">{'\u2013'}</span>
  if (column.display === 'currency') {
    const moneyField = columns.map((item) => item.cell).find((cell) => cell && (cell.currency || cell.currencyPointer))
    if (!moneyField) return <span className="lmtq-form-error">Missing currency code</span>
    const code = resolveCurrency(moneyField, record)
    if (!code.ok) return <span className="lmtq-form-error">{code.message}</span>
    try {
      return <span className="lmtq-form-num">{formatMoneyText(localeOf(locale), code.code, amount, column.scale ?? 0)}</span>
    } catch {
      return <span className="lmtq-form-error">Unknown currency code</span>
    }
  }
  return <span>{amount}</span>
}

/** The exact product of the operand fields, or undefined when a row lacks one of them. */
function multiply(row: unknown, column: ComputedModel): string | undefined {
  if (!isRecord(row)) return undefined
  const operands: string[] = []
  for (const name of column.of) {
    const operand = operandOf(readOwn(row, name))
    if (operand === undefined) return undefined
    operands.push(operand)
  }
  return multiplyExact(operands, column.scale)
}

function totalText(op: 'sum' | 'count' | 'min' | 'max', column: string, field: FieldModel, rows: unknown[]): string {
  const computed = field.computed?.find((item) => item.id === column)
  const values = rows.map((row) => {
    if (computed) return multiply(row, computed)
    if (!isRecord(row)) return undefined
    return operandOf(readOwn(row, column))
  })
  const present = values.filter((value): value is string => value !== undefined)
  if (op === 'count') return String(rows.length)
  if (present.length === 0) return '–'
  const scale = computed?.scale ?? field.columns?.find((item) => item.field === column)?.cell?.decimal?.scale
  if (op === 'min' || op === 'max') return padToScale(extremeOf(present, op), scale)
  return padToScale(sumExact(present), scale)
}

function readRows(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

type RowPhase = 'clean' | 'edited' | 'saving' | 'saved' | 'failed'

interface RowCommitState {
  phase: RowPhase
  message?: string
  errors?: readonly SchemaError[]
}

function rowPhase(state: RowCommitState | undefined, dirty: boolean): RowPhase {
  if (state?.phase === 'saving') return 'saving'
  if (state?.phase === 'failed') return 'failed'
  if (dirty) return 'edited'
  if (state?.phase === 'saved') return 'saved'
  return 'clean'
}

function keyIssueText(pointer: string | undefined, rowKey: string | null, duplicates: ReadonlySet<string>): string | undefined {
  if (!pointer) return undefined
  if (rowKey === null) return `This row has no value for rowKey ${pointer}`
  if (duplicates.has(rowKey)) return `Duplicate row key "${rowKey}"`
  return undefined
}

function RowStatus({ phase, message }: { phase: RowPhase; message?: string }) {
  if (phase === 'edited') return <p className="lmtq-form-line-status lmtq-form-line-edited">Edited</p>
  if (phase === 'saving') return <p className="lmtq-form-line-status" role="status">Saving</p>
  if (phase === 'saved') return <p className="lmtq-form-line-status lmtq-form-line-saved" role="status">Saved</p>
  if (phase === 'failed') {
    return (
      <p className="lmtq-form-line-status lmtq-form-error" role="alert">
        {message || 'This row could not be saved'}
      </p>
    )
  }
  return null
}

export function remember(event: { target: EventTarget | null }, prior: Map<string, unknown>, record: unknown) {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  const pointer = target.closest('[data-pointer]')?.getAttribute('data-pointer')
  if (!pointer || prior.has(pointer)) return
  prior.set(pointer, readPath(record, pointer))
}

export function onGridKey(event: ReactKeyboardEvent<HTMLDivElement>, prior: Map<string, unknown>, setPointer: (pointer: string, value: unknown) => void) {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  if (event.key === 'Enter' && target instanceof HTMLInputElement) event.preventDefault()
  if (event.key === 'Escape') {
    const pointer = target.closest('[data-pointer]')?.getAttribute('data-pointer')
    if (pointer && prior.has(pointer)) setPointer(pointer, prior.get(pointer))
    prior.delete(pointer ?? '')
    target.blur()
    return
  }
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'radio') {
    const start = target.selectionStart
    const end = target.selectionEnd
    if (start !== null && end !== null && start !== end) return
    if (event.key === 'ArrowLeft' && start !== null && start !== 0) return
    if (event.key === 'ArrowRight' && end !== null && end !== target.value.length) return
  }
  const cell = target.closest('td')
  const row = target.closest('tr')
  if (!cell || !row?.parentElement) return
  const column = [...row.children].indexOf(cell)
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    const bodyRows = [...row.parentElement.children]
    const nextRow = bodyRows[bodyRows.indexOf(row) + (event.key === 'ArrowDown' ? 1 : -1)]
    const next = nextRow?.children[column]?.querySelector('input, select, textarea')
    if (next instanceof HTMLElement) {
      event.preventDefault()
      next.focus()
    }
    return
  }
  const sibling = event.key === 'ArrowRight' ? cell.nextElementSibling : cell.previousElementSibling
  const next = sibling?.querySelector('input, select, textarea')
  if (next instanceof HTMLElement) {
    event.preventDefault()
    next.focus()
  }
}

export function concreteRows(value: unknown): unknown[] {
  return readRows(value)
}
