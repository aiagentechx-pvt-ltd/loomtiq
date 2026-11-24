import { DButton, DCheck, DInput, DSelect, DTextArea } from './antd-parts.js'
import { MoveMenu } from './move-menu.js'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { DndContext, closestCenter, useDroppable, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { SchemaForm } from '@loomtiq/schema-form'
import { assessDocument } from './assess.js'
import { LookupPanel } from './lookup-panel.js'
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
import { commitHistory, redoHistory, undoHistory, type History } from './history.js'
import { emittedDocument, exportDefinitionJson, exportPair, importDefinition, importPair, sameDocument } from './io.js'
import { DESIGNER_MESSAGES, type DesignerMessageKey } from './messages.js'

type Text = Record<DesignerMessageKey, string>
import {
  addField,
  addSection,
  moveField,
  moveSection,
  placeSection,
  removeField,
  setDisplay,
  setEnum,
  setSchemaWidget,
  setKeyword,
  setMessage,
  setPurpose,
  setReadOnly,
  setRequired,
  setRequiredWhenVisible,
  setSectionColumns,
  setSpan,
  setSteps,
  setUiText,
  setVisibleWhen,
  type EditOptions,
  type EditResult,
} from './mutate.js'
import { compileNamePattern } from './names.js'
import { plainUiSchema } from './plain-ui.js'
import { sampleRecord } from './sample.js'
import type { BuiltInFieldType, DesignerDoc, DesignerState, FormDesignerProps } from './types.js'
import { BUILTIN_FIELD_TYPES } from './types.js'
import {
  displayChoices,
  schemaWidgetChoices,
  fieldsOf,
  propertySchema,
  purposeOf,
  rjsfWidgetChoices,
  sectionsOf,
} from './view.js'
import { isRecord } from './tree.js'

export function FormDesigner(props: FormDesignerProps) {
  return (
    <DesignerShell classPrefix={props.classPrefix} theme={props.theme} label={props.messages?.loading ?? DESIGNER_MESSAGES.loading}>
      <DesignerLive {...props} />
    </DesignerShell>
  )
}

function DesignerLive(props: FormDesignerProps) {
  const mode = props.mode ?? 'edit'
  const schemaMode = props.schemaMode ?? 'free'
  const baseId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const [history, setHistory] = useState<History<DesignerDoc>>(() => ({ past: [], present: props.defaultValue, future: [] }))
  const [selected, setSelected] = useState<string | undefined>()
  const [reported, setReported] = useState<DesignerState | undefined>()
  const [pending, setPending] = useState(true)
  const [notice, setNotice] = useState<string | undefined>()
  const [saveError, setSaveError] = useState<string | undefined>()
  const [preview, setPreview] = useState<'light' | 'dark' | 'mobile'>('light')
  const [plain, setPlain] = useState(false)
  const [exportText, setExportText] = useState<string | undefined>()
  const baseline = useRef(props.defaultValue)
  const doc = history.present
  const dirty = history.past.length > 0
  const text = useMemo(() => messagesOf(props.messages), [props.messages])
  const namePattern = compileNamePattern(props.namePattern)
  const extensions = useMemo(() => registrations(props), [props.widgets, props.displayTypes, props.palette])
  const widgetKey = Object.keys(props.widgets ?? {}).join('\n')
  const displayKey = Object.keys(props.displayTypes ?? {}).join('\n')
  const editOptions: EditOptions = {
    schemaMode,
    namePattern: namePattern.pattern,
    widgets: widgetKey === '' ? [] : widgetKey.split('\n'),
    displays: displayKey === '' ? [] : displayKey.split('\n'),
  }
  const changeRef = useRef(props.onChange)
  const validationRef = useRef(props.onValidationChange)
  changeRef.current = props.onChange
  validationRef.current = props.onValidationChange
  const fieldListLocked = mode !== 'edit' || schemaMode === 'fixed'
  const layoutLocked = mode !== 'edit'
  const constraintsLocked = mode !== 'edit'
  const serial = JSON.stringify(doc)
  const noteKey = JSON.stringify(props.verificationNotes ?? null)
  const sensors = useDesignerSensors()
  const narrow = useContainerNarrow(rootRef)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const state = assessDocument(doc, {
        widgets: editOptions.widgets,
        displays: editOptions.displays,
        extensions,
        audience: props.audience,
        verificationNotes: props.verificationNotes,
        dirty,
        namePatternError: namePattern.error,
      })
      setReported(state)
      setPending(false)
      const payload = emittedDocument(baseline.current, doc, dirty)
      validationRef.current?.(state)
      changeRef.current?.(payload, state)
    }, DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [serial, dirty, props.audience, props.verificationNotes, namePattern.error, extensions, widgetKey, displayKey, noteKey])

  function apply(result: EditResult) {
    if (mode !== 'edit') return
    if (!result.ok) {
      setNotice(result.message)
      return
    }
    setNotice(undefined)
    setSaveError(undefined)
    setPending(true)
    setHistory((current) => commitHistory(current, result.doc, sameDocument))
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    handleUndoKey(
      event,
      mode,
      () => setHistory((current) => undoHistory(current)),
      () => setHistory((current) => redoHistory(current)),
    )
  }

  const state = reported
  const saveDisabled = mode !== 'edit' || pending || !state || !state.valid
  const purpose = purposeOf(doc)
  const sections = sectionsOf(doc)
  const fields = fieldsOf(doc)
  const prefixClass = prefixClassOf(props.classPrefix)

  async function save() {
    if (saveDisabled || !state) return
    const payload = emittedDocument(baseline.current, doc, dirty)
    try {
      await props.onSave?.(payload)
      setSaveError(undefined)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : text.saveFailed)
    }
  }

  if (mode === 'preview') {
    return (
      <div ref={rootRef} className={`lmtq-root lmtq-designer${prefixClass}`} data-theme={themeAttr(props.theme)} data-lmtq-ready="true">
        <LivePreview doc={doc} props={props} preview={preview} plain={false} text={text} />
      </div>
    )
  }

  const popupContainer = () => props.portalContainer ?? rootRef.current

  return (
    <div
      ref={rootRef}
      className={`lmtq-root lmtq-designer${prefixClass}`}
      data-theme={themeAttr(props.theme)}
      data-lmtq-ready="true"
      onKeyDown={onKeyDown}
      role="region"
      aria-label="Form designer"
    >
      {narrow ? (
        <p className="lmtq-designer-warning" role="status">
          {text.narrow}
        </p>
      ) : null}
      <div className="lmtq-designer-toolbar">
        <DButton type="button" className="lmtq-designer-button" disabled={mode !== 'edit' || history.past.length === 0} onClick={() => setHistory((current) => undoHistory(current))}>
          {text.undo}
        </DButton>
        <DButton type="button" className="lmtq-designer-button" disabled={mode !== 'edit' || history.future.length === 0} onClick={() => setHistory((current) => redoHistory(current))}>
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
        <DButton type="button" className="lmtq-designer-button" aria-pressed={plain} onClick={() => setPlain((value) => !value)}>
          {text.plainView}
        </DButton>
        <DButton type="button" className="lmtq-designer-button" onClick={() => setExportText(exportDefinitionJson(emittedDocument(baseline.current, doc, dirty)))}>
          {text.exportDefinition}
        </DButton>
        <DButton
          type="button"
          className="lmtq-designer-button"
          onClick={() => {
            const pair = exportPair(emittedDocument(baseline.current, doc, dirty))
            setExportText(`${pair.schemaJson}\n\n${pair.uiSchemaJson}`)
          }}
        >
          {text.exportPair}
        </DButton>
        <p role="status">
          {text.problems} ({state ? state.errors.length : '…'} errors, {state ? state.warnings.length : '…'} warnings)
        </p>
        <DButton type="button" className="lmtq-designer-button" disabled={saveDisabled} onClick={() => void save()}>
          {text.save}
        </DButton>
      </div>
      {saveError ? (
        <p className="lmtq-designer-error" role="alert">
          {saveError}
        </p>
      ) : null}
      {notice ? (
        <p className="lmtq-designer-error" role="alert">
          {notice}
        </p>
      ) : null}
      {prefixClass === '' && props.classPrefix && props.classPrefix !== 'lmtq' ? (
        <p className="lmtq-designer-warning">classPrefix must be a lowercase token. Styles stay on lmtq-root.</p>
      ) : null}
      <div className="lmtq-designer-body">
        <div className="lmtq-designer-panel">
          <Palette
            doc={doc}
            fields={fields}
            props={props}
            text={text}
            baseId={baseId}
            locked={fieldListLocked}
            layoutLocked={layoutLocked}
            onAdd={(input) => apply(addField(doc, input, editOptions))}
            onPurpose={(next) => apply(setPurpose(doc, next, editOptions))}
            onSteps={(next) => apply(setSteps(doc, next, editOptions))}
            onSelect={setSelected}
          />
          {(props.virtualColumns ?? []).length > 0 ? (
            <p>
              {text.virtualColumns}: {props.virtualColumns?.map((column) => column.label).join(', ')}
            </p>
          ) : null}
        </div>
        <div className="lmtq-designer-panel">
          <DndContext sensors={sensors} collisionDetection={dragCollision} onDragEnd={onDragEnd}>
            <SortableContext items={sections.map((section) => section.id)} strategy={verticalListSortingStrategy}>
              {sections.map((section, sectionIndex) => (
                <SortableSection
                  key={section.id}
                  id={section.id}
                  title={section.title}
                  disabled={layoutLocked}
                  columns={section.columns}
                  sectionIndex={sectionIndex}
                  sectionCount={sections.length}
                  text={text}
                  onColumns={(columns) => apply(setSectionColumns(doc, section.id, columns, editOptions))}
                  onMove={(direction) => apply(moveSection(doc, section.id, direction, editOptions))}
                >
                  <SortableContext items={section.fields} strategy={verticalListSortingStrategy}>
                    <FieldDropList sectionId={section.id} disabled={layoutLocked}>
                      {section.fields.map((pointer) => {
                        const field = fields.find((item) => item.pointer === pointer)
                        return (
                          <SortableField
                            key={pointer}
                            id={pointer}
                            sectionId={section.id}
                            title={field?.title ?? pointer}
                            selected={selected === pointer}
                            disabled={layoutLocked}
                            moveLabel={text.move}
                            items={[
                              { key: 'up', label: text.moveUp },
                              { key: 'down', label: text.moveDown },
                              ...sections.map((target) => ({ key: `section:${target.id}`, label: `${text.move} ${target.title}` })),
                            ]}
                            container={popupContainer}
                            onSelect={() => setSelected(pointer)}
                            onMove={(key) => moveFieldBy(pointer, key)}
                          />
                        )
                      })}
                    </FieldDropList>
                  </SortableContext>
                </SortableSection>
              ))}
            </SortableContext>
          </DndContext>
          <DButton
            type="button"
            className="lmtq-designer-button"
            disabled={layoutLocked}
            onClick={() => apply(addSection(doc, `Section ${sections.length + 1}`, editOptions))}
          >
            {text.addSection}
          </DButton>
          <h2>Preview</h2>
          <p>{purpose === 'submit' ? text.suggestedFree : text.suggestedFixed}</p>
          <LivePreview doc={doc} props={props} preview={preview} plain={plain} text={text} />
        </div>
        <div className="lmtq-designer-panel">
          <Properties
            doc={doc}
            pointer={selected}
            baseId={baseId}
            text={text}
            props={props}
            layoutLocked={layoutLocked}
            fieldListLocked={fieldListLocked}
            constraintsLocked={constraintsLocked}
            editOptions={editOptions}
            apply={apply}
            onDelete={() => {
              if (!selected) return
              apply(removeField(doc, selected, editOptions))
              setSelected(undefined)
            }}
          />
          <h2>{text.problems}</h2>
          <ul>
            {(state?.errors ?? []).map((problem) => (
              <li key={`e-${problem.code}-${problem.pointer}-${problem.message}`}>
                <DButton type="button" className="lmtq-designer-button lmtq-designer-error" onClick={() => setSelected(problem.pointer)}>
                  {problem.message}
                </DButton>
              </li>
            ))}
            {(state?.warnings ?? []).map((problem) => (
              <li key={`w-${problem.code}-${problem.pointer}-${problem.message}`}>
                <DButton type="button" className="lmtq-designer-button lmtq-designer-warning" onClick={() => setSelected(problem.pointer)}>
                  {problem.message}
                </DButton>
              </li>
            ))}
          </ul>
          <ImportBox
            baseId={baseId}
            text={text}
            disabled={mode !== 'edit'}
            onDefinition={(raw) => {
              const outcome = importDefinition(doc, raw)
              if (!outcome.applied) {
                setNotice(outcome.errors[0]?.message ?? 'Import was not applied')
                return
              }
              setNotice(outcome.warnings[0]?.message)
              setPending(true)
              setHistory((current) => commitHistory(current, outcome.doc, sameDocument))
            }}
            onPair={(schema, ui) => {
              const outcome = importPair(doc, schema, ui)
              if (!outcome.applied) {
                setNotice(outcome.errors[0]?.message ?? 'Import was not applied')
                return
              }
              setNotice(undefined)
              setPending(true)
              setHistory((current) => commitHistory(current, outcome.doc, sameDocument))
            }}
          />
          {exportText ? <pre className="lmtq-designer-output">{exportText}</pre> : null}
        </div>
      </div>
    </div>
  )

  function onDragEnd(event: DragEndEvent) {
    const over = event.over
    if (layoutLocked || !over || event.active.id === over.id) return
    const activeKind = event.active.data.current?.kind
    const overKind = over.data.current?.kind
    if (activeKind === 'section' && overKind === 'section') {
      const to = sections.findIndex((section) => section.id === String(over.id))
      if (to < 0) return
      apply(placeSection(doc, String(event.active.id), to, editOptions))
      return
    }
    if (activeKind !== 'field') return
    const pointer = String(event.active.id)
    if (overKind === 'field') {
      const located = sections
        .map((section) => ({ section, index: section.fields.indexOf(String(over.id)) }))
        .find((item) => item.index >= 0)
      if (!located) return
      apply(moveField(doc, pointer, located.section.id, located.index, editOptions))
      return
    }
    if (overKind === 'field-list' && typeof over.data.current?.sectionId === 'string') {
      const sectionId = over.data.current.sectionId
      const section = sections.find((item) => item.id === sectionId)
      if (!section) return
      apply(moveField(doc, pointer, sectionId, section.fields.filter((field) => field !== pointer).length, editOptions))
    }
  }

  function shiftField(current: DesignerDoc, pointer: string, direction: -1 | 1) {
    const located = sectionsOf(current)
      .map((section) => ({ section, index: section.fields.indexOf(pointer) }))
      .find((item) => item.index >= 0)
    if (!located) return
    const nextIndex = located.index + direction
    if (nextIndex < 0 || nextIndex >= located.section.fields.length) return
    apply(moveField(current, pointer, located.section.id, nextIndex, editOptions))
  }

  function moveFieldBy(pointer: string, key: string) {
    if (key === 'up' || key === 'down') {
      shiftField(doc, pointer, key === 'up' ? -1 : 1)
      return
    }
    const section = sections.find((item) => `section:${item.id}` === key)
    if (!section) return
    apply(moveField(doc, pointer, section.id, section.fields.length, editOptions))
  }
}

function Palette({
  doc,
  fields,
  props,
  text,
  baseId,
  locked,
  layoutLocked,
  onAdd,
  onPurpose,
  onSteps,
  onSelect,
}: {
  doc: DesignerDoc
  fields: ReturnType<typeof fieldsOf>
  props: FormDesignerProps
  text: Text
  baseId: string
  locked: boolean
  layoutLocked: boolean
  onAdd: (input: Parameters<typeof addField>[1]) => void
  onPurpose: (purpose: 'edit' | 'submit') => void
  onSteps: (steps: boolean) => void
  onSelect: (pointer: string) => void
}) {
  const hidden = new Set(props.palette?.hide ?? [])
  const types = BUILTIN_FIELD_TYPES.filter((type) => !hidden.has(type))
  const [name, setName] = useState('')
  const [title, setTitle] = useState('')
  const [type, setType] = useState<string>('text')
  const [extra, setExtra] = useState('')
  const [currency, setCurrency] = useState('')
  const [scale, setScale] = useState('2')
  const [source, setSource] = useState(props.dataSources?.[0]?.id ?? '')
  const [valueColumn, setValueColumn] = useState('')
  const [labelColumn, setLabelColumn] = useState('')
  const [lineColumn, setLineColumn] = useState('')
  const purpose = purposeOf(doc)
  return (
    <div>
      <h2>Fields</h2>
      <ul>
        {fields.map((field) => (
          <li key={field.pointer}>
            <DButton type="button" className="lmtq-designer-button" onClick={() => onSelect(field.pointer)}>
              {field.title}
            </DButton>
            {field.placed ? null : <span className="lmtq-designer-unplaced">{text.unplaced}</span>}
          </li>
        ))}
      </ul>
      <label htmlFor={`${baseId}-name`}>{text.fieldName}</label>
      <DInput id={`${baseId}-name`} className="lmtq-designer-input" value={name} disabled={locked} onChange={(event) => setName(event.target.value)} />
      <label htmlFor={`${baseId}-title`}>{text.fieldTitle}</label>
      <DInput id={`${baseId}-title`} className="lmtq-designer-input" value={title} disabled={locked} onChange={(event) => setTitle(event.target.value)} />
      <label htmlFor={`${baseId}-type`}>{text.fieldType}</label>
      <DSelect id={`${baseId}-type`} className="lmtq-designer-select" value={type} disabled={locked} onChange={(event) => setType(event.target.value)}>
        {types.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
        {(props.palette?.fieldTypes ?? []).map((item) => (
          <option key={item.name} value={item.name}>
            {item.label}
          </option>
        ))}
      </DSelect>
      {type === 'select' ? (
        <>
          <label htmlFor={`${baseId}-enum`}>Allowed values</label>
          <DInput id={`${baseId}-enum`} className="lmtq-designer-input" value={extra} disabled={locked} onChange={(event) => setExtra(event.target.value)} />
        </>
      ) : null}
      {type === 'money' ? (
        <>
          <label htmlFor={`${baseId}-currency`}>Currency</label>
          <DInput id={`${baseId}-currency`} className="lmtq-designer-input" value={currency} disabled={locked} onChange={(event) => setCurrency(event.target.value)} />
        </>
      ) : null}
      {type === 'decimal' ? (
        <>
          <label htmlFor={`${baseId}-scale`}>Decimal places</label>
          <DInput id={`${baseId}-scale`} className="lmtq-designer-input" value={scale} disabled={locked} onChange={(event) => setScale(event.target.value)} />
        </>
      ) : null}
      {type === 'lookup' ? (
        <>
          <label htmlFor={`${baseId}-source`}>Source</label>
          <DSelect id={`${baseId}-source`} className="lmtq-designer-select" value={source} disabled={locked || (props.dataSources ?? []).length === 0} onChange={(event) => setSource(event.target.value)}>
            {(props.dataSources ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </DSelect>
          <label htmlFor={`${baseId}-value`}>Value column</label>
          <DInput id={`${baseId}-value`} className="lmtq-designer-input" value={valueColumn} disabled={locked} onChange={(event) => setValueColumn(event.target.value)} />
          <label htmlFor={`${baseId}-label-col`}>Label column</label>
          <DInput id={`${baseId}-label-col`} className="lmtq-designer-input" value={labelColumn} disabled={locked} onChange={(event) => setLabelColumn(event.target.value)} />
          {(props.dataSources ?? []).length === 0 ? <p className="lmtq-designer-warning">No data source is available</p> : null}
        </>
      ) : null}
      {type === 'lines' ? (
        <>
          <label htmlFor={`${baseId}-line`}>Column name</label>
          <DInput id={`${baseId}-line`} className="lmtq-designer-input" value={lineColumn} disabled={locked} onChange={(event) => setLineColumn(event.target.value)} />
        </>
      ) : null}
      <DButton
        type="button"
        className="lmtq-designer-button"
        disabled={locked || (type === 'lookup' && (props.dataSources ?? []).length === 0)}
        onClick={() => {
          const preset = props.palette?.fieldTypes?.find((item) => item.name === type)
          if (preset) {
            onAdd({
              type: preset.preset.base === 'number' ? 'number' : preset.preset.base === 'integer' ? 'integer' : preset.preset.base === 'boolean' ? 'boolean' : 'text',
              name,
              title,
              pattern: preset.preset.pattern,
              format: preset.preset.format,
              widget: preset.preset.widget,
              schemaWidget: preset.preset.schemaWidget,
            })
            return
          }
          onAdd({
            type: type as BuiltInFieldType,
            name,
            title,
            enumValues: type === 'select' ? extra.split(',').map((item) => item.trim()).filter((item) => item !== '') : undefined,
            currency: type === 'money' ? currency.trim() : undefined,
            scale: type === 'decimal' && /^[0-9]+$/.test(scale.trim()) ? Number(scale.trim()) : undefined,
            lookup: type === 'lookup' ? { source, valueColumn, labelColumn } : undefined,
            lineColumn: type === 'lines' ? lineColumn : undefined,
          })
        }}
      >
        {text.addField}
      </DButton>
      <DCheck
        checked={isRecord(doc.uiSchema['ui:loomtiq']) && doc.uiSchema['ui:loomtiq'].steps === true}
        disabled={layoutLocked}
        onChange={(event) => onSteps(event.target.checked)}
      >
        {text.steps} <span className="lmtq-designer-tag">{text.lmtqOnly}</span>
      </DCheck>
      {props.hidePurpose ? null : (
        <label>
          <span className="lmtq-designer-tags">
            {text.purpose} <span className="lmtq-designer-tag">{text.layout}</span> <span className="lmtq-designer-tag">{text.lmtqOnly}</span>
          </span>
          <DSelect
            className="lmtq-designer-select"
            aria-label={text.purpose}
            value={purpose}
            disabled={layoutLocked}
            onChange={(event) => onPurpose(event.target.value === 'submit' ? 'submit' : 'edit')}
          >
            <option value="edit">edit</option>
            <option value="submit">submit</option>
          </DSelect>
        </label>
      )}
    </div>
  )

}

function Properties(props: {
  doc: DesignerDoc
  pointer: string | undefined
  baseId: string
  text: Text
  props: FormDesignerProps
  layoutLocked: boolean
  fieldListLocked: boolean
  constraintsLocked: boolean
  editOptions: EditOptions
  apply: (result: EditResult) => void
  onDelete: () => void
}) {
  const schema = props.pointer ? propertySchema(props.doc, props.pointer) : undefined
  const name = props.pointer?.slice(1)
  const ui = name && isRecord(props.doc.uiSchema[name]) ? props.doc.uiSchema[name] : undefined
  const lmtq = ui && isRecord(ui['ui:loomtiq']) ? ui['ui:loomtiq'] : undefined
  if (!props.pointer || !schema || !name) return <p>Select a field</p>
  const pointer = props.pointer
  const required = Array.isArray(props.doc.dataSchema.required) && props.doc.dataSchema.required.includes(name)
  const kind = schema.type
  const regExp = props.props.regExp
  const pattern = typeof schema.pattern === 'string' ? schema.pattern : ''
  return (
    <div>
      <h2>{typeof schema.title === 'string' ? schema.title : name}</h2>
      <TagRow text={props.text} kind="data" />
      <DCheck checked={required} disabled={props.constraintsLocked} onChange={(event) => props.apply(setRequired(props.doc, pointer, event.target.checked))}>
        {props.text.required}
      </DCheck>
      <DCheck checked={schema.readOnly === true} disabled={props.constraintsLocked} onChange={(event) => props.apply(setReadOnly(props.doc, pointer, event.target.checked))}>
        {props.text.readOnly}
      </DCheck>
      {kind === 'string' ? (
        <>
          <Numberish id={`${props.baseId}-min-length`} label="Min length" value={schema.minLength} disabled={props.constraintsLocked} onCommit={(value) => props.apply(setKeyword(props.doc, pointer, 'minLength', value, props.editOptions))} />
          <Numberish id={`${props.baseId}-max-length`} label="Max length" value={schema.maxLength} disabled={props.constraintsLocked} onCommit={(value) => props.apply(setKeyword(props.doc, pointer, 'maxLength', value, props.editOptions))} />
          <label htmlFor={`${props.baseId}-pattern`}>Pattern</label>
          <DInput
            id={`${props.baseId}-pattern`}
            className="lmtq-designer-input"
            defaultValue={pattern}
            disabled={props.constraintsLocked}
            onBlur={(event) => props.apply(setKeyword(props.doc, pointer, 'pattern', event.target.value === '' ? undefined : event.target.value, props.editOptions))}
          />
          <PatternSample pattern={pattern} regExp={regExp} text={props.text} />
        </>
      ) : null}
      {kind === 'number' || kind === 'integer' ? (
        <>
          <Numberish id={`${props.baseId}-min`} label="Min" value={schema.minimum} disabled={props.constraintsLocked} onCommit={(value) => props.apply(setKeyword(props.doc, pointer, 'minimum', value, props.editOptions))} />
          <Numberish id={`${props.baseId}-max`} label="Max" value={schema.maximum} disabled={props.constraintsLocked} onCommit={(value) => props.apply(setKeyword(props.doc, pointer, 'maximum', value, props.editOptions))} />
        </>
      ) : null}
      {kind === 'array' ? (
        <Numberish id={`${props.baseId}-max-items`} label="Max rows" value={schema.maxItems} disabled={props.constraintsLocked} onCommit={(value) => props.apply(setKeyword(props.doc, pointer, 'maxItems', value, props.editOptions))} />
      ) : null}
      {kind === 'string' ? (
        <>
          <label htmlFor={`${props.baseId}-values`}>Allowed values</label>
          <DInput
            id={`${props.baseId}-values`}
            className="lmtq-designer-input"
            defaultValue={Array.isArray(schema.enum) ? schema.enum.join(', ') : ''}
            disabled={props.constraintsLocked}
            onBlur={(event) => {
              const values = event.target.value.split(',').map((item) => item.trim()).filter((item) => item !== '')
              props.apply(setEnum(props.doc, pointer, values))
            }}
          />
        </>
      ) : null}
      <label htmlFor={`${props.baseId}-message`}>Message</label>
      <DInput
        id={`${props.baseId}-message`}
        className="lmtq-designer-input"
        disabled={props.constraintsLocked}
        onBlur={(event) => props.apply(setMessage(props.doc, pointer, 'minimum', event.target.value === '' ? undefined : event.target.value))}
      />
      <TagRow text={props.text} kind="layout" />
      <Textish id={`${props.baseId}-label`} label="Label" value={ui?.['ui:title']} disabled={props.layoutLocked} onCommit={(value) => props.apply(setUiText(props.doc, pointer, 'ui:title', value, props.editOptions))} />
      <Textish id={`${props.baseId}-help`} label="Help" value={ui?.['ui:help']} disabled={props.layoutLocked} onCommit={(value) => props.apply(setUiText(props.doc, pointer, 'ui:help', value, props.editOptions))} />
      <Textish id={`${props.baseId}-placeholder`} label="Placeholder" value={ui?.['ui:placeholder']} disabled={props.layoutLocked} onCommit={(value) => props.apply(setUiText(props.doc, pointer, 'ui:placeholder', value, props.editOptions))} />
      <label htmlFor={`${props.baseId}-widget`}>
        Widget <span className="lmtq-designer-tag">{props.text.layout}</span>
      </label>
      <DSelect
        id={`${props.baseId}-widget`}
        className="lmtq-designer-select"
        disabled={props.layoutLocked}
        value={typeof ui?.['ui:widget'] === 'string' ? ui['ui:widget'] : typeof lmtq?.widget === 'string' ? lmtq.widget : ''}
        onChange={(event) => {
          const value = event.target.value
          if (value === '') return
          const lmtqNames = new Set(schemaWidgetChoices(schema, Object.keys(props.props.widgets ?? {})))
          if (lmtqNames.has(value) || props.props.widgets?.[value]?.rjsfName !== true && props.props.widgets?.[value]) {
            const host = props.props.widgets?.[value]
            if (host?.rjsfName) props.apply(setUiText(props.doc, pointer, 'ui:widget', value, props.editOptions))
            else props.apply(setSchemaWidget(props.doc, pointer, value, props.editOptions))
            return
          }
          props.apply(setUiText(props.doc, pointer, 'ui:widget', value, props.editOptions))
        }}
      >
        <option value="">Default</option>
        {rjsfWidgetChoices(schema).map((widget) => (
          <option key={widget} value={widget}>
            {widget}
          </option>
        ))}
        {schemaWidgetChoices(schema, Object.keys(props.props.widgets ?? {})).map((widget) => (
          <option key={widget} value={widget}>
            {widget}
          </option>
        ))}
        {Object.entries(props.props.widgets ?? {}).map(([widget, host]) => (
          <option key={widget} value={widget}>
            {host.label}
          </option>
        ))}
      </DSelect>
      <label htmlFor={`${props.baseId}-display`}>
        Display <span className="lmtq-designer-tag">{props.text.lmtqOnly}</span>
      </label>
      <DSelect
        id={`${props.baseId}-display`}
        className="lmtq-designer-select"
        disabled={props.layoutLocked}
        value={typeof lmtq?.display === 'string' ? lmtq.display : ''}
        onChange={(event) => props.apply(setDisplay(props.doc, pointer, event.target.value === '' ? undefined : event.target.value, props.editOptions))}
      >
        <option value="">Default</option>
        {displayChoices(schema, Object.keys(props.props.displayTypes ?? {})).map((display) => (
          <option key={display} value={display}>
            {display}
          </option>
        ))}
      </DSelect>
      <label htmlFor={`${props.baseId}-span`}>
        Span <span className="lmtq-designer-tag">{props.text.lmtqOnly}</span>
      </label>
      <DSelect
        id={`${props.baseId}-span`}
        className="lmtq-designer-select"
        disabled={props.layoutLocked}
        value={lmtq?.span === 2 || lmtq?.span === 3 ? String(lmtq.span) : '1'}
        onChange={(event) => props.apply(setSpan(props.doc, pointer, Number(event.target.value) as 1 | 2 | 3, props.editOptions))}
      >
        <option value={1}>1</option>
        <option value={2}>2</option>
        <option value={3}>3</option>
      </DSelect>
      <VisibleEditor doc={props.doc} pointer={props.pointer} lmtq={lmtq} fields={fieldsOf(props.doc)} disabled={props.layoutLocked} apply={props.apply} editOptions={props.editOptions} constraintsLocked={props.constraintsLocked} lmtqOnly={props.text.lmtqOnly} />
      {lmtq?.widget === 'dataset-lookup' ? (
        <LookupPanel
          doc={props.doc}
          pointer={props.pointer}
          lmtq={lmtq}
          text={props.text}
          dataSources={props.props.dataSources}
          locked={props.layoutLocked}
          apply={props.apply}
        />
      ) : null}
      <DButton type="button" className="lmtq-designer-button" disabled={props.fieldListLocked} onClick={props.onDelete}>
        {props.text.deleteField}
      </DButton>
    </div>
  )
}

function VisibleEditor({
  doc,
  pointer,
  lmtq,
  fields,
  disabled,
  constraintsLocked,
  apply,
  editOptions,
  lmtqOnly,
}: {
  doc: DesignerDoc
  pointer: string
  lmtq: Record<string, unknown> | undefined
  fields: ReturnType<typeof fieldsOf>
  disabled: boolean
  constraintsLocked: boolean
  apply: (result: EditResult) => void
  editOptions: EditOptions
  lmtqOnly: string
}) {
  const when = lmtq && isRecord(lmtq.visibleWhen) ? lmtq.visibleWhen : undefined
  const siblings = fields.filter((field) => field.pointer !== pointer)
  return (
    <div>
      <label htmlFor={`${pointer}-when`}>
        Visible when <span className="lmtq-designer-tag">{lmtqOnly}</span>
      </label>
      <DSelect
        id={`${pointer}-when`}
        className="lmtq-designer-select"
        disabled={disabled}
        value={typeof when?.pointer === 'string' ? when.pointer : ''}
        onChange={(event) => {
          if (event.target.value === '') apply(setVisibleWhen(doc, pointer, undefined, editOptions))
          else apply(setVisibleWhen(doc, pointer, { pointer: event.target.value, op: 'filled' }, editOptions))
        }}
      >
        <option value="">Always</option>
        {siblings.map((field) => (
          <option key={field.pointer} value={field.pointer}>
            {field.title}
          </option>
        ))}
      </DSelect>
      <DCheck disabled={constraintsLocked || !when} onChange={(event) => apply(setRequiredWhenVisible(doc, pointer, event.target.checked))}>
        Required when visible
      </DCheck>
    </div>
  )
}

function LivePreview({
  doc,
  props,
  preview,
  plain,
  text,
}: {
  doc: DesignerDoc
  props: FormDesignerProps
  preview: 'light' | 'dark' | 'mobile'
  plain: boolean
  text: Text
}) {
  const [accepted, setAccepted] = useState<string | undefined>()
  const purpose = purposeOf(doc)
  const ui = plain ? plainUiSchema(doc.uiSchema) : doc.uiSchema
  const sample = props.sampleData?.[0] ?? sampleRecord(doc.dataSchema)
  const widgets = Object.fromEntries(Object.entries(props.widgets ?? {}).map(([name, widget]) => [name, widget.component]))
  const displays = Object.fromEntries(Object.entries(props.displayTypes ?? {}).map(([name, display]) => [name, display.component]))
  const steps = isRecord(doc.uiSchema['ui:loomtiq']) && doc.uiSchema['ui:loomtiq'].steps === true
  return (
    <div className={preview === 'mobile' ? 'lmtq-designer-mobile' : undefined}>
      {accepted ? <p role="status">{accepted}</p> : null}
      {steps && purpose === 'submit' && !plain ? <p>{text.steps}</p> : null}
      <SchemaForm
        dataSchema={doc.dataSchema}
        uiSchema={ui}
        mode={purpose === 'submit' ? 'submit' : 'edit'}
        value={purpose === 'edit' ? sample : undefined}
        before={purpose === 'edit' ? sample : undefined}
        theme={preview === 'dark' ? 'dark' : 'light'}
        locale={props.locale ?? 'en'}
        widgets={widgets}
        displayTypes={displays}
        dataSources={props.dataSources}
        engine={props.engine}
        label="Preview"
        onSubmit={() => setAccepted(text.previewAccepted)}
        onSaveDraft={purpose === 'submit' ? props.onSaveDraft : undefined}
      />
    </div>
  )
}

function ImportBox({
  baseId,
  text,
  disabled,
  onDefinition,
  onPair,
}: {
  baseId: string
  text: Text
  disabled: boolean
  onDefinition: (raw: string) => void
  onPair: (schema: string, ui: string) => void
}) {
  const [raw, setRaw] = useState('')
  const [schema, setSchema] = useState('')
  const [ui, setUi] = useState('')
  return (
    <div>
      <label htmlFor={`${baseId}-import-definition`}>{text.importDefinition}</label>
      <DTextArea id={`${baseId}-import-definition`} className="lmtq-designer-input" value={raw} disabled={disabled} onChange={(event) => setRaw(event.target.value)} />
      <DButton type="button" className="lmtq-designer-button" disabled={disabled} onClick={() => onDefinition(raw)}>
        {text.importDefinition}
      </DButton>
      <label htmlFor={`${baseId}-import-schema`}>schema.json</label>
      <DTextArea id={`${baseId}-import-schema`} className="lmtq-designer-input" value={schema} disabled={disabled} onChange={(event) => setSchema(event.target.value)} />
      <label htmlFor={`${baseId}-import-ui`}>uiSchema.json</label>
      <DTextArea id={`${baseId}-import-ui`} className="lmtq-designer-input" value={ui} disabled={disabled} onChange={(event) => setUi(event.target.value)} />
      <DButton type="button" className="lmtq-designer-button" disabled={disabled} onClick={() => onPair(schema, ui)}>
        {text.importPair}
      </DButton>
    </div>
  )
}

function TagRow({ text, kind }: { text: Text; kind: 'data' | 'layout' }) {
  return (
    <p className="lmtq-designer-tags">
      <span className="lmtq-designer-tag">{kind === 'data' ? text.data : text.layout}</span>
    </p>
  )
}

function Numberish({
  id,
  label,
  value,
  disabled,
  onCommit,
}: {
  id: string
  label: string
  value: unknown
  disabled: boolean
  onCommit: (value: number | undefined) => void
}) {
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <DInput
        id={id}
        className="lmtq-designer-input"
        defaultValue={typeof value === 'number' ? String(value) : ''}
        disabled={disabled}
        onBlur={(event) => onCommit(event.target.value === '' ? undefined : Number(event.target.value))}
      />
    </>
  )
}

function Textish({
  id,
  label,
  value,
  disabled,
  onCommit,
}: {
  id: string
  label: string
  value: unknown
  disabled: boolean
  onCommit: (value: string | undefined) => void
}) {
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <DInput
        id={id}
        className="lmtq-designer-input"
        defaultValue={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onBlur={(event) => onCommit(event.target.value === '' ? undefined : event.target.value)}
      />
    </>
  )
}

function PatternSample({ pattern, regExp, text }: { pattern: string; regExp?: (pattern: string, flags: string) => RegExp; text: Text }) {
  const [sample, setSample] = useState('')
  const id = useId()
  let note: string = text.patternStored
  if (regExp && pattern) {
    try {
      note = regExp(pattern, '').test(sample) ? text.patternMatches : text.patternMisses
    } catch {
      note = text.patternStored
    }
  }
  return (
    <>
      <label htmlFor={id}>Pattern sample</label>
      <DInput id={id} className="lmtq-designer-input" value={sample} onChange={(event) => setSample(event.target.value)} />
      <p>{note}</p>
    </>
  )
}

function registrations(props: FormDesignerProps) {
  return [
    ...Object.keys(props.widgets ?? {}).map((name) => ({ name, kind: 'widget' as const })),
    ...Object.keys(props.displayTypes ?? {}).map((name) => ({ name, kind: 'display' as const })),
    ...(props.palette?.fieldTypes ?? []).map((item) => ({ name: item.name, kind: 'palette' as const })),
  ]
}

const dragCollision: CollisionDetection = (args) => {
  const kind = args.active.data.current?.kind
  const droppableContainers = args.droppableContainers.filter((container) => {
    const over = container.data.current?.kind
    if (kind === 'section') return over === 'section'
    if (kind === 'field') return over === 'field' || over === 'field-list'
    return false
  })
  return closestCenter({ ...args, droppableContainers })
}

function SortableSection({
  id,
  title,
  disabled,
  columns,
  sectionIndex,
  sectionCount,
  text,
  onColumns,
  onMove,
  children,
}: {
  id: string
  title: string
  disabled: boolean
  columns: number
  sectionIndex: number
  sectionCount: number
  text: Text
  onColumns: (columns: 1 | 2 | 3) => void
  onMove: (direction: -1 | 1) => void
  children: ReactNode
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } = useSortable({
    id,
    disabled,
    data: { kind: 'section' },
  })
  return (
    <section ref={setNodeRef} style={sortableStyle(transform, transition)} data-lmtq-sort={id} aria-label={title}>
      <div className="lmtq-designer-row">
        <DButton
          type="button"
          className="lmtq-designer-button"
          aria-label={`Drag ${title}`}
          disabled={disabled}
          ref={setActivatorNodeRef}
          {...(disabled ? {} : attributes)}
          {...(disabled ? {} : listeners)}
        >
          Drag
        </DButton>
        <h2>{title}</h2>
        <label>
          Columns
          <DSelect
            className="lmtq-designer-select"
            aria-label={`${title} columns`}
            value={columns}
            disabled={disabled}
            onChange={(event) => onColumns(Number(event.target.value) as 1 | 2 | 3)}
          >
            <option value={1}>1</option>
            <option value={2}>2</option>
            <option value={3}>3</option>
          </DSelect>
        </label>
        <DButton type="button" className="lmtq-designer-button" disabled={disabled || sectionIndex === 0} onClick={() => onMove(-1)}>
          {text.moveUp}
        </DButton>
        <DButton type="button" className="lmtq-designer-button" disabled={disabled || sectionIndex === sectionCount - 1} onClick={() => onMove(1)}>
          {text.moveDown}
        </DButton>
      </div>
      {children}
    </section>
  )
}

function FieldDropList({ sectionId, disabled, children }: { sectionId: string; disabled: boolean; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: `drop:${sectionId}`, disabled, data: { kind: 'field-list', sectionId } })
  return <ul ref={setNodeRef}>{children}</ul>
}

function SortableField({
  id,
  sectionId,
  title,
  selected,
  disabled,
  moveLabel,
  items,
  container,
  onSelect,
  onMove,
}: {
  id: string
  sectionId: string
  title: string
  selected: boolean
  disabled: boolean
  moveLabel: string
  items: readonly { key: string; label: string }[]
  container: () => HTMLElement | null
  onSelect: () => void
  onMove: (key: string) => void
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } = useSortable({
    id,
    disabled,
    data: { kind: 'field', sectionId, pointer: id },
  })
  return (
    <li ref={setNodeRef} style={sortableStyle(transform, transition)} data-lmtq-sort={id} className={selected ? 'lmtq-designer-selected' : undefined}>
      <DButton
        type="button"
        className="lmtq-designer-button"
        aria-label={`Drag ${title}`}
        disabled={disabled}
        ref={setActivatorNodeRef}
        {...(disabled ? {} : attributes)}
        {...(disabled ? {} : listeners)}
      >
        Drag
      </DButton>
      <DButton type="button" className="lmtq-designer-button" onClick={onSelect}>
        {title}
      </DButton>
      <MoveMenu label={moveLabel} disabled={disabled} items={items} container={container} onSelect={onMove} />
    </li>
  )
}
