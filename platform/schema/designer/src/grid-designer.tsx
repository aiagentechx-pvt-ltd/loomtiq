import { DButton, DCheck, DInput, DSelect, DTextArea } from './antd-parts.js'
import { MoveMenu } from './move-menu.js'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { DndContext, closestCenter, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { SchemaGrid } from '@loomtiq/schema-grid'
import { assessGrid } from './assess.js'
import {
  DEBOUNCE_MS,
  DesignerShell,
  handleUndoKey,
  messagesOf,
  prefixClassOf,
  sortableStyle,
  themeAttr,
  useContainerNarrow,
  useDesignerSensors,
} from './chrome.js'
import {
  addTagRule,
  placeColumn,
  removeColumn,
  removeTagRule,
  reorderColumns,
  setCard,
  setColumnAlign,
  setColumnDisplay,
  setColumnFlag,
  setColumnLabel,
  setColumnLabelColumn,
  setColumnOption,
  setColumnPin,
  setColumnWidth,
  setRowKey,
  setThresholds,
  shiftColumn,
  TAG_TONES,
  type GridEdit,
} from './grid-mutate.js'
import { columnsOf, offeredDisplays, railOf, sampleRows, schemaAt, suggestedValues, type ColumnView } from './grid-view.js'
import { commitHistory, redoHistory, undoHistory, type History } from './history.js'
import { emittedGrid, exportGridJson, importGrid, sameGrid } from './io.js'
import { DESIGNER_MESSAGES, type DesignerMessageKey } from './messages.js'
import { compileNamePattern } from './names.js'
import { isRecord } from './tree.js'
import type { GridDesignerDoc, GridDesignerProps, HostDisplay } from './types.js'

type Text = Record<DesignerMessageKey, string>

const columnCollision: CollisionDetection = (args) => {
  const droppableContainers = args.droppableContainers.filter((container) => container.data.current?.kind === 'column')
  return closestCenter({ ...args, droppableContainers })
}

export function GridDesigner(props: GridDesignerProps) {
  return (
    <DesignerShell classPrefix={props.classPrefix} theme={props.theme} label={props.messages?.loading ?? DESIGNER_MESSAGES.loading}>
      <GridLive {...props} />
    </DesignerShell>
  )
}

function GridLive(props: GridDesignerProps) {
  const mode = props.mode ?? 'edit'
  const baseId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const [history, setHistory] = useState<History<GridDesignerDoc>>(() => ({ past: [], present: props.defaultValue, future: [] }))
  const [selected, setSelected] = useState<string | undefined>()
  const [reported, setReported] = useState<ReturnType<typeof assessGrid> | undefined>()
  const [pending, setPending] = useState(true)
  const [notice, setNotice] = useState<string | undefined>()
  const [saveError, setSaveError] = useState<string | undefined>()
  const [preview, setPreview] = useState<'light' | 'dark' | 'mobile'>('light')
  const [exportText, setExportText] = useState<string | undefined>()
  const baseline = useRef(props.defaultValue)
  const doc = history.present
  const dirty = history.past.length > 0
  const text = useMemo(() => messagesOf(props.messages), [props.messages])
  const namePattern = compileNamePattern(props.namePattern)
  const narrow = useContainerNarrow(rootRef)
  const sensors = useDesignerSensors()
  const extensions = useMemo(() => registrations(props), [props.widgets, props.displayTypes, props.palette])
  const displayKey = Object.keys(props.displayTypes ?? {}).join('\n')
  const widgetKey = Object.keys(props.widgets ?? {}).join('\n')
  const virtualKey = (props.virtualColumns ?? []).map((column) => `${column.id}:${column.type ?? ''}`).join('\n')
  const displays = displayKey === '' ? [] : displayKey.split('\n')
  const virtuals = props.virtualColumns ?? []
  const changeRef = useRef(props.onChange)
  const validationRef = useRef(props.onValidationChange)
  changeRef.current = props.onChange
  validationRef.current = props.onValidationChange
  const locked = mode !== 'edit'
  const serial = JSON.stringify(doc)
  const noteKey = JSON.stringify(props.verificationNotes ?? null)
  const columns = columnsOf(doc)
  const rail = railOf(doc, virtuals)
  const rows = sampleRows(doc.dataSchema, props.sampleData)
  const prefixClass = prefixClassOf(props.classPrefix)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const state = assessGrid(doc, {
        widgets: widgetKey === '' ? [] : widgetKey.split('\n'),
        displays,
        extensions,
        audience: props.audience,
        verificationNotes: props.verificationNotes,
        dirty,
        namePatternError: namePattern.error,
        virtualColumns: virtuals,
      })
      setReported(state)
      setPending(false)
      const payload = emittedGrid(baseline.current, doc, dirty)
      validationRef.current?.(state)
      changeRef.current?.(payload, state)
    }, DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [serial, dirty, props.audience, props.verificationNotes, namePattern.error, extensions, widgetKey, displayKey, noteKey, virtualKey])

  function apply(result: GridEdit) {
    if (locked) return
    if (!result.ok) {
      setNotice(result.message)
      return
    }
    setNotice(undefined)
    setSaveError(undefined)
    setPending(true)
    setHistory((current) => commitHistory(current, result.doc, sameGrid))
  }

  async function save() {
    const state = reported
    if (locked || pending || !state?.valid) return
    const payload = emittedGrid(baseline.current, doc, dirty)
    try {
      await props.onSave?.(payload)
      setSaveError(undefined)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : text.saveFailed)
    }
  }

  const previewNode = (
    <GridPreview doc={doc} props={props} preview={preview} rows={rows} displays={displays} virtuals={virtuals.map((column) => column.id)} />
  )

  if (mode === 'preview') {
    return (
      <div ref={rootRef} className={`lmtq-root lmtq-designer${prefixClass}`} data-theme={themeAttr(props.theme)} data-lmtq-ready="true">
        {previewNode}
      </div>
    )
  }

  const popupContainer = () => props.portalContainer ?? rootRef.current
  const moveItems = [
    { key: 'up', label: text.moveUp },
    { key: 'down', label: text.moveDown },
  ]
  const state = reported
  const saveDisabled = locked || pending || !state || !state.valid
  const selectedColumn = columns.find((column) => column.id === selected)

  return (
    <div
      ref={rootRef}
      className={`lmtq-root lmtq-designer${prefixClass}`}
      data-theme={themeAttr(props.theme)}
      data-lmtq-ready="true"
      onKeyDown={(event) =>
        handleUndoKey(
          event,
          mode,
          () => setHistory((current) => undoHistory(current)),
          () => setHistory((current) => redoHistory(current)),
        )
      }
      role="region"
      aria-label="Grid designer"
    >
      {narrow ? (
        <p className="lmtq-designer-warning" role="status">
          {text.narrow}
        </p>
      ) : null}
      <div className="lmtq-designer-toolbar">
        <DButton type="button" className="lmtq-designer-button" disabled={locked || history.past.length === 0} onClick={() => setHistory((current) => undoHistory(current))}>
          {text.undo}
        </DButton>
        <DButton type="button" className="lmtq-designer-button" disabled={locked || history.future.length === 0} onClick={() => setHistory((current) => redoHistory(current))}>
          {text.redo}
        </DButton>
        <DButton type="button" className="lmtq-designer-button" aria-pressed={preview === 'light'} onClick={() => setPreview('light')}>
          {text.previewLight}
        </DButton>
        <DButton type="button" className="lmtq-designer-button" aria-pressed={preview === 'dark'} onClick={() => setPreview('dark')}>
          {text.previewDark}
        </DButton>
        <DButton type="button" className="lmtq-designer-button" aria-pressed={preview === 'mobile'} onClick={() => setPreview('mobile')}>
          {text.previewMobile}
        </DButton>
        <DButton type="button" className="lmtq-designer-button" onClick={() => setExportText(exportGridJson(emittedGrid(baseline.current, doc, dirty)))}>
          {text.exportDefinition}
        </DButton>
        <p role="status">
          {text.problems} ({state ? state.errors.length : '…'} errors, {state ? state.warnings.length : '…'} warnings)
        </p>
        <DButton type="button" className="lmtq-designer-button" disabled={saveDisabled} onClick={() => void save()}>
          {text.save}
        </DButton>
      </div>
      {saveError ? <p className="lmtq-designer-error" role="alert">{saveError}</p> : null}
      {notice ? <p className="lmtq-designer-error" role="alert">{notice}</p> : null}
      {prefixClass === '' && props.classPrefix && props.classPrefix !== 'lmtq' ? (
        <p className="lmtq-designer-warning">classPrefix must be a lowercase token. Styles stay on lmtq-root.</p>
      ) : null}
      <div className="lmtq-designer-body">
        <div className="lmtq-designer-panel">
          <h2>{text.fieldsHeading}</h2>
          <ul>
            {rail.filter((item) => item.kind === 'field').map((item) => (
              <li key={item.pointer} className={item.placed ? undefined : 'lmtq-designer-unplaced'}>
                <span>{item.label}</span>
                <DButton type="button" className="lmtq-designer-button" disabled={locked || item.placed} onClick={() => apply(placeColumn(doc, item.pointer, virtuals))}>
                  {text.addColumn} {item.label}
                </DButton>
              </li>
            ))}
          </ul>
          <h2>{text.virtualHeading}</h2>
          <ul>
            {rail.filter((item) => item.kind === 'virtual').map((item) => (
              <li key={item.pointer} className={item.placed ? undefined : 'lmtq-designer-unplaced'}>
                <span>{item.label}</span>
                <DButton type="button" className="lmtq-designer-button" disabled={locked || item.placed} onClick={() => apply(placeColumn(doc, item.pointer, virtuals))}>
                  {text.addColumn} {item.label}
                </DButton>
              </li>
            ))}
          </ul>
        </div>
        <div className="lmtq-designer-panel">
          <DndContext sensors={sensors} collisionDetection={columnCollision} onDragEnd={onDragEnd}>
            <SortableContext items={columns.map((column) => column.id)} strategy={verticalListSortingStrategy}>
              <ul>
                {columns.map((column) => (
                  <SortableColumn
                    key={column.id}
                    column={column}
                    selected={selected === column.id}
                    disabled={locked}
                    moveLabel={text.move}
                    items={moveItems}
                    container={popupContainer}
                    onSelect={() => setSelected(column.id)}
                    onMove={(key) => {
                      if (key === 'up') shift(column.id, -1)
                      if (key === 'down') shift(column.id, 1)
                    }}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
          <h2>Preview</h2>
          {previewNode}
        </div>
        <div className="lmtq-designer-panel">
          <LayoutFields doc={doc} columns={columns} text={text} locked={locked} apply={apply} />
          {selectedColumn ? (
            <ColumnFields
              doc={doc}
              column={selectedColumn}
              props={props}
              text={text}
              baseId={baseId}
              locked={locked}
              rows={rows}
              apply={apply}
              onDelete={() => {
                apply(removeColumn(doc, selectedColumn.id))
                setSelected(undefined)
              }}
            />
          ) : null}
          <h2>{text.problems}</h2>
          <ul>
            {(state?.errors ?? []).map((problem) => (
              <li key={`e-${problem.code}-${problem.pointer}-${problem.message}`}>
                <DButton type="button" className="lmtq-designer-button lmtq-designer-error" onClick={() => selectProblem(problem.pointer)}>
                  {problem.message}
                </DButton>
              </li>
            ))}
            {(state?.warnings ?? []).map((problem) => (
              <li key={`w-${problem.code}-${problem.pointer}-${problem.message}`}>
                <DButton type="button" className="lmtq-designer-button lmtq-designer-warning" onClick={() => selectProblem(problem.pointer)}>
                  {problem.message}
                </DButton>
              </li>
            ))}
          </ul>
          <ImportBox
            baseId={baseId}
            text={text}
            disabled={locked}
            onImport={(raw) => {
              const outcome = importGrid(doc, raw, { virtualColumns: virtuals.map((column) => column.id), displays })
              if (!outcome.applied) {
                setNotice(outcome.errors.map((error) => error.message).join(' '))
                return
              }
              setNotice(outcome.warnings.map((warning) => warning.message).join(' ') || undefined)
              setPending(true)
              setHistory((current) => commitHistory(current, outcome.doc, sameGrid))
            }}
          />
          {exportText ? <pre className="lmtq-designer-output">{exportText}</pre> : null}
        </div>
      </div>
    </div>
  )

  function onDragEnd(event: DragEndEvent) {
    if (locked || !event.over || event.active.id === event.over.id) return
    apply(reorderColumns(doc, String(event.active.id), String(event.over.id)))
  }

  function shift(id: string, direction: -1 | 1) {
    apply(shiftColumn(doc, id, direction))
  }

  function selectProblem(pointer: string) {
    const match = columns.find((column) => column.pointer === pointer || column.id === pointer)
    if (match) setSelected(match.id)
  }
}

function GridPreview(props: {
  doc: GridDesignerDoc
  props: GridDesignerProps
  preview: 'light' | 'dark' | 'mobile'
  rows: Record<string, unknown>[]
  displays: string[]
  virtuals: string[]
}) {
  const virtualColumns = props.props.virtualColumns ?? []
  return (
    <div className={props.preview === 'mobile' ? 'lmtq-designer-mobile' : undefined}>
      <SchemaGrid
        dataSchema={props.doc.dataSchema}
        layout={props.doc.gridLayout}
        rows={props.rows}
        virtualColumns={props.virtuals}
        displays={props.displays}
        dataSources={props.props.dataSources}
        locale={props.props.locale ?? 'en'}
        theme={props.preview === 'dark' ? 'dark' : 'light'}
        label="Preview"
        resolveVirtual={(pointer, row) => {
          if (Object.hasOwn(row, pointer)) return row[pointer]
          return virtualColumns.find((column) => column.id === pointer)?.label
        }}
      />
    </div>
  )
}

function LayoutFields(props: {
  doc: GridDesignerDoc
  columns: ColumnView[]
  text: Text
  locked: boolean
  apply: (result: GridEdit) => void
}) {
  const card = isRecord(props.doc.gridLayout.card) ? props.doc.gridLayout.card : undefined
  const title = typeof card?.title === 'string' ? card.title : ''
  const subtitle = typeof card?.subtitle === 'string' ? card.subtitle : ''
  const fields = Array.isArray(card?.fields) ? card.fields.filter((id): id is string => typeof id === 'string') : []
  const rowKey = typeof props.doc.gridLayout.rowKey === 'string' ? props.doc.gridLayout.rowKey : ''
  const scalars = railOf(props.doc, []).filter((item) => item.kind === 'field' && (item.fieldKind === 'string' || item.fieldKind === 'number' || item.fieldKind === 'integer' || item.fieldKind === 'boolean'))
  return (
    <div>
      <label>
        {props.text.rowKey}
        <DSelect
          className="lmtq-designer-select"
          aria-label={props.text.rowKey}
          value={rowKey}
          disabled={props.locked}
          onChange={(event) => props.apply(setRowKey(props.doc, event.target.value === '' ? undefined : event.target.value))}
        >
          <option value="">{props.text.none}</option>
          {scalars.map((field) => (
            <option key={field.pointer} value={field.pointer}>
              {field.label}
            </option>
          ))}
        </DSelect>
      </label>
      <label>
        {props.text.cardTitle}
        <DSelect
          className="lmtq-designer-select"
          aria-label={props.text.cardTitle}
          value={title}
          disabled={props.locked}
          onChange={(event) => {
            const next = event.target.value
            if (next === '') props.apply(setCard(props.doc, undefined))
            else props.apply(setCard(props.doc, { title: next, ...(subtitle ? { subtitle } : {}), fields }))
          }}
        >
          <option value="">{props.text.none}</option>
          {props.columns.map((column) => (
            <option key={column.id} value={column.id}>
              {column.label}
            </option>
          ))}
        </DSelect>
      </label>
      <label>
        {props.text.cardSubtitle}
        <DSelect
          className="lmtq-designer-select"
          aria-label={props.text.cardSubtitle}
          value={subtitle}
          disabled={props.locked || title === ''}
          onChange={(event) => {
            const next = event.target.value
            if (title === '') return
            props.apply(setCard(props.doc, { title, ...(next ? { subtitle: next } : {}), fields }))
          }}
        >
          <option value="">{props.text.none}</option>
          {props.columns.map((column) => (
            <option key={column.id} value={column.id}>
              {column.label}
            </option>
          ))}
        </DSelect>
      </label>
      <fieldset>
        <legend>{props.text.cardFields}</legend>
        {props.columns.map((column) => (
          <DCheck
            key={column.id}
            checked={fields.includes(column.id)}
            disabled={props.locked || title === ''}
            onChange={(event) => {
              if (title === '') return
              const next = event.target.checked ? [...fields, column.id] : fields.filter((id) => id !== column.id)
              props.apply(setCard(props.doc, { title, ...(subtitle ? { subtitle } : {}), fields: next }))
            }}
          >
            {column.label}
          </DCheck>
        ))}
      </fieldset>
    </div>
  )
}

function ColumnFields(props: {
  doc: GridDesignerDoc
  column: ColumnView
  props: GridDesignerProps
  text: Text
  baseId: string
  locked: boolean
  rows: Record<string, unknown>[]
  apply: (result: GridEdit) => void
  onDelete: () => void
}) {
  const schema = props.column.pointer.startsWith('/') ? schemaAt(props.doc.dataSchema, props.column.pointer) : undefined
  const virtual = (props.props.virtualColumns ?? []).find((column) => column.id === props.column.pointer)
  const host = Object.entries(props.props.displayTypes ?? {}).map(([name, display]) => ({ name, appliesTo: display.appliesTo }))
  const builtinVirtual = props.column.pointer === '$select' || props.column.pointer === '$actions'
  const choices = builtinVirtual ? [] : offeredDisplays(schema ?? (props.column.pointer.startsWith('$') ? { type: virtual?.type ?? 'string' } : undefined), host)
  const suggestions = suggestedValues(schema, props.column.pointer, props.rows)
  const hostDisplay: HostDisplay | undefined = props.column.display ? props.props.displayTypes?.[props.column.display] : undefined
  return (
    <div>
      <p className="lmtq-designer-tags">
        <span className="lmtq-designer-tag">{props.text.layout}</span>
        <span className="lmtq-designer-tag">{props.text.lmtqOnly}</span>
      </p>
      <CommitText label={props.text.columnLabel} value={props.column.label} disabled={props.locked} onCommit={(value) => props.apply(setColumnLabel(props.doc, props.column.id, value))} />
      <CommitText
        label={props.text.columnWidth}
        value={props.column.width === undefined ? '' : String(props.column.width)}
        disabled={props.locked}
        onCommit={(value) => props.apply(setColumnWidth(props.doc, props.column.id, value.trim() === '' ? undefined : Number(value)))}
      />
      <DCheck checked={props.column.pin === 'left'} disabled={props.locked} onChange={(event) => props.apply(setColumnPin(props.doc, props.column.id, event.target.checked ? 'left' : undefined))}>
        {props.text.pinLeft}
      </DCheck>
      <DCheck checked={props.column.hidden} disabled={props.locked} onChange={(event) => props.apply(setColumnFlag(props.doc, props.column.id, 'hidden', event.target.checked))}>
        {props.text.hiddenColumn}
      </DCheck>
      <DCheck checked={props.column.sortable} disabled={props.locked} onChange={(event) => props.apply(setColumnFlag(props.doc, props.column.id, 'sortable', event.target.checked))}>
        {props.text.sortableColumn}
      </DCheck>
      <DCheck checked={props.column.filterable} disabled={props.locked} onChange={(event) => props.apply(setColumnFlag(props.doc, props.column.id, 'filterable', event.target.checked))}>
        {props.text.filterableColumn}
      </DCheck>
      <label>
        {props.text.align}
        <DSelect
          className="lmtq-designer-select"
          aria-label={props.text.align}
          value={props.column.align ?? ''}
          disabled={props.locked}
          onChange={(event) => {
            const value = event.target.value
            props.apply(setColumnAlign(props.doc, props.column.id, value === 'start' || value === 'end' ? value : undefined))
          }}
        >
          <option value="">{props.text.displayDefault}</option>
          <option value="start">start</option>
          <option value="end">end</option>
        </DSelect>
      </label>
      {builtinVirtual ? (
        <p>{props.column.pointer === '$select' ? 'Select has no display type' : 'Actions has no display type'}</p>
      ) : (
        <label>
          {props.text.displayType}
          <DSelect
            className="lmtq-designer-select"
            aria-label={props.text.displayType}
            value={props.column.display ?? ''}
            disabled={props.locked}
            onChange={(event) =>
              props.apply(setColumnDisplay(props.doc, props.column.id, event.target.value === '' ? undefined : event.target.value, host, virtual?.type))
            }
          >
            <option value="">{props.text.displayDefault}</option>
            {choices.map((choice) => (
              <option key={choice} value={choice}>
                {choice}
              </option>
            ))}
          </DSelect>
        </label>
      )}
      {props.column.display === 'lookup' ? (
        <CommitText
          label={props.text.labelColumn}
          value={props.column.labelColumn ?? ''}
          disabled={props.locked}
          onCommit={(value) => props.apply(setColumnLabelColumn(props.doc, props.column.id, value))}
        />
      ) : null}
      {props.column.display === 'number' || props.column.display === 'currency' ? (
        <CommitText
          label={props.text.decimals}
          value={props.column.decimals === undefined ? '' : String(props.column.decimals)}
          disabled={props.locked}
          onCommit={(value) => props.apply(setColumnOption(props.doc, props.column.id, 'decimals', value.trim() === '' ? undefined : Number(value)))}
        />
      ) : null}
      {props.column.display === 'currency' ? (
        <CommitText label={props.text.currencyCode} value={props.column.currency ?? ''} disabled={props.locked} onCommit={(value) => props.apply(setColumnOption(props.doc, props.column.id, 'currency', value.trim() === '' ? undefined : value.trim()))} />
      ) : null}
      {props.column.display === 'date' ? (
        <label>
          {props.text.dateStyle}
          <DSelect
            className="lmtq-designer-select"
            aria-label={props.text.dateStyle}
            value={props.column.dateStyle ?? ''}
            disabled={props.locked}
            onChange={(event) => props.apply(setColumnOption(props.doc, props.column.id, 'dateStyle', event.target.value === '' ? undefined : event.target.value))}
          >
            <option value="">{props.text.displayDefault}</option>
            <option value="medium">medium</option>
            <option value="iso">iso</option>
            <option value="dmy">dmy</option>
          </DSelect>
        </label>
      ) : null}
      {props.column.display === 'tag' || props.column.display === 'badge' ? (
        <label>
          {props.text.tagFallback}
          <DSelect
            className="lmtq-designer-select"
            aria-label={props.text.tagFallback}
            value={props.column.tagFallback ?? ''}
            disabled={props.locked}
            onChange={(event) => props.apply(setColumnOption(props.doc, props.column.id, 'tagFallback', event.target.value === '' ? undefined : event.target.value))}
          >
            <option value="">{props.text.displayDefault}</option>
            <option value="auto">auto</option>
            {TAG_TONES.map((tone) => (
              <option key={tone} value={tone}>
                {tone}
              </option>
            ))}
          </DSelect>
        </label>
      ) : null}
      {props.column.display === 'confidence' ? (
        <ThresholdEditor doc={props.doc} column={props.column} text={props.text} locked={props.locked} apply={props.apply} />
      ) : null}
      {hostDisplay?.optionsSchema?.map((field) => (
        <CommitText
          key={field.name}
          label={field.label}
          value=""
          disabled={props.locked}
          onCommit={(value) => {
            const parsed = field.type === 'number' ? Number(value) : field.type === 'boolean' ? value === 'true' : value
            props.apply(setColumnOption(props.doc, props.column.id, field.name, value.trim() === '' ? undefined : parsed))
          }}
        />
      ))}
      {props.column.display === 'tag' || props.column.display === 'badge' ? (
        <ColourRules doc={props.doc} column={props.column} text={props.text} baseId={props.baseId} locked={props.locked} suggestions={suggestions} apply={props.apply} />
      ) : null}
      <DButton type="button" className="lmtq-designer-button" disabled={props.locked} onClick={props.onDelete}>
        {props.text.deleteField}
      </DButton>
    </div>
  )
}

function ColourRules(props: {
  doc: GridDesignerDoc
  column: ColumnView
  text: Text
  baseId: string
  locked: boolean
  suggestions: Array<string | number | boolean>
  apply: (result: GridEdit) => void
}) {
  const [match, setMatch] = useState('')
  const [tone, setTone] = useState<(typeof TAG_TONES)[number]>('neutral')
  const [label, setLabel] = useState('')
  return (
    <fieldset>
      <legend>{props.text.colourRules}</legend>
      <ul>
        {props.column.tagRules.map((rule, index) => (
          <li key={`${String(rule.match)}-${rule.tone}-${index}`}>
            <span>{String(rule.match)}</span> <span>{rule.tone}</span> {rule.label ? <span>{rule.label}</span> : null}
            <DButton type="button" className="lmtq-designer-button" disabled={props.locked} onClick={() => props.apply(removeTagRule(props.doc, props.column.id, index))}>
              {props.text.removeRule}
            </DButton>
          </li>
        ))}
      </ul>
      {props.suggestions.map((value) => (
        <DButton key={`${typeof value}:${String(value)}`} type="button" className="lmtq-designer-button" disabled={props.locked} onClick={() => setMatch(String(value))}>
          {String(value)}
        </DButton>
      ))}
      <label htmlFor={`${props.baseId}-match`}>{props.text.colourMatch}</label>
      <DInput id={`${props.baseId}-match`} className="lmtq-designer-input" value={match} disabled={props.locked} onChange={(event) => setMatch(event.target.value)} />
      <label htmlFor={`${props.baseId}-tone`}>{props.text.colourTone}</label>
      <DSelect id={`${props.baseId}-tone`} className="lmtq-designer-select" value={tone} disabled={props.locked} onChange={(event) => setTone(event.target.value as (typeof TAG_TONES)[number])}>
        {TAG_TONES.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </DSelect>
      <label htmlFor={`${props.baseId}-rule-label`}>{props.text.colourLabel}</label>
      <DInput id={`${props.baseId}-rule-label`} className="lmtq-designer-input" value={label} disabled={props.locked} onChange={(event) => setLabel(event.target.value)} />
      <DButton
        type="button"
        className="lmtq-designer-button"
        disabled={props.locked}
        onClick={() => {
          const suggested = props.suggestions.find((value) => String(value) === match)
          const stored = suggested !== undefined ? suggested : match
          props.apply(addTagRule(props.doc, props.column.id, { match: stored, tone, ...(label.trim() ? { label: label.trim() } : {}) }))
        }}
      >
        {props.text.addRule}
      </DButton>
    </fieldset>
  )
}

function ThresholdEditor(props: {
  doc: GridDesignerDoc
  column: ColumnView
  text: Text
  locked: boolean
  apply: (result: GridEdit) => void
}) {
  const [low, setLow] = useState(props.column.thresholds ? String(props.column.thresholds.low) : '')
  const [mid, setMid] = useState(props.column.thresholds ? String(props.column.thresholds.mid) : '')
  return (
    <div>
      <label>
        {props.text.thresholdLow}
        <DInput className="lmtq-designer-input" value={low} disabled={props.locked} onChange={(event) => setLow(event.target.value)} />
      </label>
      <label>
        {props.text.thresholdMid}
        <DInput className="lmtq-designer-input" value={mid} disabled={props.locked} onChange={(event) => setMid(event.target.value)} />
      </label>
      <DButton
        type="button"
        className="lmtq-designer-button"
        disabled={props.locked}
        onClick={() => {
          if (low.trim() === '' && mid.trim() === '') {
            props.apply(setThresholds(props.doc, props.column.id, undefined))
            return
          }
          props.apply(setThresholds(props.doc, props.column.id, { low: Number(low), mid: Number(mid) }))
        }}
      >
        {props.text.setThresholds}
      </DButton>
    </div>
  )
}

function CommitText(props: { label: string; value: string; disabled: boolean; onCommit: (value: string) => void }) {
  const id = useId()
  const [draft, setDraft] = useState(props.value)
  useEffect(() => setDraft(props.value), [props.value])
  return (
    <>
      <label htmlFor={id}>{props.label}</label>
      <DInput
        id={id}
        className="lmtq-designer-input"
        value={draft}
        disabled={props.disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== props.value) props.onCommit(draft)
        }}
      />
    </>
  )
}

function ImportBox(props: { baseId: string; text: Text; disabled: boolean; onImport: (raw: string) => void }) {
  const [raw, setRaw] = useState('')
  return (
    <div>
      <label htmlFor={`${props.baseId}-import`}>{props.text.importDefinition}</label>
      <DTextArea id={`${props.baseId}-import`} className="lmtq-designer-input" value={raw} disabled={props.disabled} onChange={(event) => setRaw(event.target.value)} />
      <DButton type="button" className="lmtq-designer-button" disabled={props.disabled} onClick={() => props.onImport(raw)}>
        {props.text.importDefinition}
      </DButton>
    </div>
  )
}

function SortableColumn(props: {
  column: ColumnView
  selected: boolean
  disabled: boolean
  moveLabel: string
  items: readonly { key: string; label: string }[]
  container: () => HTMLElement | null
  onSelect: () => void
  onMove: (key: string) => void
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } = useSortable({
    id: props.column.id,
    disabled: props.disabled,
    data: { kind: 'column' },
  })
  return (
    <li ref={setNodeRef} style={sortableStyle(transform, transition)} data-lmtq-sort={props.column.id} className={props.selected ? 'lmtq-designer-selected' : undefined}>
      <DButton
        type="button"
        className="lmtq-designer-button"
        aria-label={`Drag ${props.column.label}`}
        disabled={props.disabled}
        ref={setActivatorNodeRef}
        {...(props.disabled ? {} : attributes)}
        {...(props.disabled ? {} : listeners)}
      >
        Drag
      </DButton>
      <DButton type="button" className="lmtq-designer-button" onClick={props.onSelect}>
        {props.column.label}
      </DButton>
      <MoveMenu label={props.moveLabel} disabled={props.disabled} items={props.items} container={props.container} onSelect={props.onMove} />
    </li>
  )
}

function registrations(props: GridDesignerProps) {
  return [
    ...Object.keys(props.widgets ?? {}).map((name) => ({ name, kind: 'widget' as const })),
    ...Object.keys(props.displayTypes ?? {}).map((name) => ({ name, kind: 'display' as const })),
    ...(props.palette?.fieldTypes ?? []).map((item) => ({ name: item.name, kind: 'palette' as const })),
  ]
}
