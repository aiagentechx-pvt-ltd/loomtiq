import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { FormProvider, useForm, useWatch, type FieldValues, type Resolver } from 'react-hook-form'
import { SchemaButton } from './antd-button.js'
import { SchemaTheme } from './theme.js'
import { LIMITS, type SchemaError } from '@loomtiq/schema-core'
import { useArmedAction } from '@loomtiq/schema-grid'
import { gateRecord } from './assess.js'
import { browserErrors } from './browser-errors.js'
import { omitOptionalReadOnly, problemList, schemaDefaults, splitDraft } from './defaults.js'
import { FieldBlock, hasRequiredMarker } from './fields.js'
import { clearFormModelCache, getFormModel, type FormModel } from './model.js'
import { isRecord, isUnsafeKey, plainCopy, readOwn, toFormValue } from './plain.js'
import { LookupSourcesProvider } from './sources.js'
import { RecordProvider, type RecordApi } from './store.js'
import type { FormAction, SchemaFormProps, FormSubmitMeta } from './types.js'
import { blockingUnsafe, unsafeErrors } from './unsafe.js'
import { writePath } from './values.js'

const RETRY = 'Something went wrong. Try again.'

export function SchemaForm(props: SchemaFormProps) {
  const mode = props.mode ?? 'edit'
  const maxBytes = props.maxRecordBytes ?? LIMITS.maxRecordBytes
  const widgetNames = Object.keys(props.widgets ?? {})
  const displayNames = Object.keys(props.displayTypes ?? {})
  const model = useMemo(
    () => getFormModel({ dataSchema: props.dataSchema, uiSchema: props.uiSchema, mode, widgets: widgetNames, displays: displayNames }),
    [props.dataSchema, props.uiSchema, mode, widgetNames.join('\n'), displayNames.join('\n')],
  )
  const blocked = sourceErrors([props.value, props.defaultValue, props.draft, props.initialValues], maxBytes)
  if (blocked.length > 0) {
    return (
      <SchemaTheme mode={props.theme}>
        <ErrorPanel messages={blocked} theme={props.theme} />
      </SchemaTheme>
    )
  }
  if (!model.ok) {
    return (
      <SchemaTheme mode={props.theme}>
        <ErrorPanel messages={model.messages} theme={props.theme} />
      </SchemaTheme>
    )
  }
  return (
    <SchemaTheme mode={props.theme}>
      <FormBody {...props} mode={mode} maxBytes={maxBytes} model={model} />
    </SchemaTheme>
  )
}

function FormBody(props: SchemaFormProps & { mode: 'edit' | 'submit'; maxBytes: number; model: Extract<FormModel, { ok: true }> }) {
  const started = useRef(typeof performance === 'undefined' ? 0 : performance.now())
  const honeypotRef = useRef<HTMLInputElement>(null)
  const lock = useRef(false)
  const [locked, setLocked] = useState(false)
  const [clientErrors, setClientErrors] = useState<SchemaError[]>([])
  const [failure, setFailure] = useState<string | undefined>()
  const [step, setStep] = useState(0)
  const errorRef = useRef<SchemaError[]>([])
  const propsRef = useRef(props)
  propsRef.current = props
  const widgetKey = Object.keys(props.widgets ?? {}).join('\n')
  const displayKey = Object.keys(props.displayTypes ?? {}).join('\n')
  const initial = useMemo(
    () => startRecord(props),
    [props.value, props.draft, props.defaultValue, props.initialValues, props.dataSchema, props.uiSchema, props.mode, widgetKey, displayKey],
  )
  const [aside, setAside] = useState<Record<string, unknown>>(() => initial.aside)
  const [notes, setNotes] = useState<string[]>(initial.notes)
  const beforeRef = useRef<unknown>(undefined)
  beforeRef.current = props.before ?? initial.values
  const resolver = useRef(
    (async (values) => {
    const current = propsRef.current
    const submitted = isRecord(values) && 'record' in values ? values.record : values
    const errors = await browserErrors({
      dataSchema: current.dataSchema,
      uiSchema: current.uiSchema,
      record: submitted,
      mode: current.mode,
      before: beforeRef.current,
      formats: current.formats,
      regExp: current.regExp,
      engine: current.engine,
      maxRecordBytes: current.maxBytes,
    })
    const unsafe = blockingUnsafe([submitted, current.value, current.draft, current.defaultValue, current.initialValues])
    const list = unsafe.length > 0 ? unsafe : errors
    errorRef.current = list
    if (list.length === 0) return { values, errors: {} }
    return { values: {}, errors: { record: { type: 'validation', message: list.map((error) => errorText(error)).join(' ') } } }
  }) as Resolver<FieldValues>,
  ).current
  const methods = useForm<FieldValues>({ defaultValues: { record: initial.values }, resolver, mode: 'onBlur' })
  const record = useWatch({ control: methods.control, name: 'record', defaultValue: initial.values })
  const linesRef = useRef(new Map<string, (index: number) => void>())
  const [generation, setGeneration] = useState(0)
  const [epoch, setEpoch] = useState(0)
  useEffect(() => {
    setAside(initial.aside)
    setNotes(initial.notes)
    methods.reset({ record: initial.values })
    setEpoch((value) => value + 1)
  }, [initial, methods])
  useEffect(() => {
    props.onChange?.(record, { dirty: methods.formState.isDirty })
  }, [record, methods.formState.isDirty, props.onChange])
  const server = props.serverErrors ?? []
  const shown = [...server, ...clientErrors]
  const autosaveIssue = props.autosaveMs !== undefined && props.autosaveMs < 5000
  useEffect(() => {
    if (!props.onSaveDraft || props.autosaveMs === undefined || props.autosaveMs < 5000) return undefined
    const timer = window.setTimeout(() => {
      void props.onSaveDraft?.(draftPayload(methods.getValues('record'), aside))
    }, props.autosaveMs)
    return () => window.clearTimeout(timer)
  }, [props.onSaveDraft, props.autosaveMs, record, aside, methods])
  async function finish(values: FieldValues) {
    const current = propsRef.current
    const submitted = isRecord(values) && 'record' in values ? values.record : values
    let token: string | undefined
    if (current.beforeSubmit) {
      try {
        const gate = await current.beforeSubmit(submitted)
        if (gate === false) return
        token = gate.token
      } catch {
        setFailure(RETRY)
        return
      }
    }
    const payload = current.mode === 'submit' ? omitOptionalReadOnly(current.dataSchema, submitted) : submitted
    const meta: FormSubmitMeta = {
      definitionId: current.definitionId,
      revision: current.revision,
      contentHash: current.contentHash,
      elapsedMs: Math.max(0, (typeof performance === 'undefined' ? 0 : performance.now()) - started.current),
      draftId: current.draftId,
      token,
      honeypot: honeypotRef.current?.value || undefined,
    }
    try {
      await current.onSubmit?.(payload, meta)
      setClientErrors([])
      setFailure(undefined)
      setGeneration((value) => value + 1)
    } catch (error) {
      const list = problemList(error)
      if (list) setClientErrors(list)
      else setFailure(RETRY)
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current) return
    lock.current = true
    setLocked(true)
    void methods.handleSubmit(
      async (values) => {
        try {
          await finish(values)
        } finally {
          lock.current = false
          setLocked(false)
        }
      },
      () => {
        setClientErrors(errorRef.current)
        focusPointer(errorRef.current[0]?.pointer, linesRef.current)
        lock.current = false
        setLocked(false)
      },
    )()
  }

  async function saveDraft() {
    const current = methods.getValues('record')
    const gated = gateRecord(current, props.maxBytes, () => plainCopy(current))
    if (gated.errors.length > 0 || gated.value === undefined) {
      setClientErrors(gated.errors)
      return
    }
    await props.onSaveDraft?.(draftPayload(gated.value, aside))
  }

  async function nextStep() {
    const section = props.model.sections[step]
    if (!section) return
    const errors = await browserErrors({
      dataSchema: props.dataSchema,
      uiSchema: props.uiSchema,
      record: methods.getValues('record'),
      mode: props.mode,
      before: beforeRef.current,
      formats: props.formats,
      regExp: props.regExp,
      engine: props.engine,
      maxRecordBytes: props.maxBytes,
    })
    const mine = errors.filter((error) => section.fields.some((field) => error.pointer === field.pointer || error.pointer.startsWith(`${field.pointer}/`)))
    if (mine.length > 0) {
      setClientErrors(mine)
      focusPointer(mine[0]?.pointer, linesRef.current)
      return
    }
    setClientErrors([])
    setStep((value) => value + 1)
  }

  const sections = props.model.steps ? props.model.sections.slice(step, step + 1) : props.model.sections
  const last = !props.model.steps || step >= props.model.sections.length - 1
  const label = props.label ?? props.model.title ?? 'Form'
  return (
    <FormProvider {...methods}>
      <LookupSourcesProvider sources={props.dataSources}>
      <RecordProvider value={recordApi(record, methods, linesRef)}>
      <form className="lmtq-root lmtq-form" data-theme={props.theme} aria-label={label} noValidate onSubmit={onSubmit} aria-busy={locked || undefined}>
        {props.model.title ? <h2 className="lmtq-form-title">{props.model.title}</h2> : null}
        {notes.map((note) => (
          <p key={note} className="lmtq-form-warning">
            {note}
          </p>
        ))}
        {props.model.warnings.map((warning, index) => (
          <p key={`${warning}-${index}`} className="lmtq-form-warning">
            {warning}
          </p>
        ))}
        {props.model.messages.map((message, index) => (
          <p key={`${message}-${index}`} className="lmtq-form-error">
            {message}
          </p>
        ))}
        {autosaveIssue ? <p className="lmtq-form-error">Autosave interval must be at least 5000 ms</p> : null}
        {shown.length > 0 ? (
          <div className="lmtq-form-summary" role="alert">
            {shown.map((error, index) => (
              <SchemaButton type="button" key={`${error.pointer}-${error.keyword}-${index}`} onClick={() => focusPointer(error.pointer, linesRef.current)}>
                {errorText(error)}
              </SchemaButton>
            ))}
          </div>
        ) : null}
        {failure ? (
          <p className="lmtq-form-error" role="alert">
            {failure}
          </p>
        ) : null}
        {sections.some((section) => hasRequiredMarker(section.fields, record, props.regExp)) ? <p className="lmtq-form-help">Required fields are marked with *</p> : null}
        {sections.map((section) => (
          <section key={section.id} className="lmtq-form-section" aria-labelledby={`${section.id}-title`}>
            <h3 id={`${section.id}-title`}>{section.title}</h3>
            {section.description ? <p>{section.description}</p> : null}
            <div className={`lmtq-form-fields lmtq-form-cols-${section.columns}`}>
              {section.fields.map((field) => (
                <FieldBlock
                  key={field.pointer}
                  field={field}
                  pointer={field.pointer}
                  record={record}
                  errors={shown}
                  locale={props.locale}
                  disabled={locked}
                  generation={generation}
                  widgets={props.widgets}
                  displays={props.displayTypes}
                  annotations={props.annotations}
                  onAnnotationActivate={props.onAnnotationActivate}
                  onLineCommit={props.onLineCommit}
                  epoch={epoch}
                  regExp={props.regExp}
                  mode={props.mode}
                />
              ))}
              {section.notes.map((note) => (
                <p key={`${note.after}-${note.text}`} className="lmtq-form-section-note">
                  {note.text}
                </p>
              ))}
            </div>
          </section>
        ))}
        {props.honeypot ? (
          <div className="lmtq-form-honeypot" aria-hidden="true">
            <label>
              Company website
              <input ref={honeypotRef} tabIndex={-1} autoComplete="off" name="lmtq-company-website" />
            </label>
          </div>
        ) : null}
        <div className="lmtq-form-actions">
          {props.model.steps && step > 0 ? (
            <SchemaButton type="button" onClick={() => setStep((value) => value - 1)}>
              Back
            </SchemaButton>
          ) : null}
          {props.model.steps && !last ? (
            <SchemaButton type="button" onClick={() => void nextStep()}>
              Next
            </SchemaButton>
          ) : (
            <SchemaButton type="submit">
              Submit
            </SchemaButton>
          )}
          {props.onSaveDraft ? (
            <SchemaButton type="button" onClick={() => void saveDraft()}>
              Save draft
            </SchemaButton>
          ) : null}
          {props.actions?.map((action) =>
            action.destructive ? (
              <ArmedButton key={action.id} action={action} disabled={locked} onAction={props.onAction} />
            ) : (
              <SchemaButton key={action.id} type="button" disabled={locked} onClick={() => props.onAction?.(action.id)}>
                {action.label}
              </SchemaButton>
            ),
          )}
        </div>
      </form>
      </RecordProvider>
      </LookupSourcesProvider>
    </FormProvider>
  )
}

function ArmedButton({ action, disabled, onAction }: { action: FormAction; disabled?: boolean; onAction?: (id: string) => void }) {
  const armed = useArmedAction({ onConfirm: () => onAction?.(action.id), hint: 'Press Enter to confirm' })
  return (
    <>
      <SchemaButton type="button" tone="danger" disabled={disabled} {...armed.buttonProps}>
        {action.label}
      </SchemaButton>
      {armed.hint ? <span {...armed.hintProps}>{armed.hint}</span> : null}
    </>
  )
}

function ErrorPanel({ messages, theme }: { messages: string[]; theme?: 'light' | 'dark' }) {
  const id = useId()
  return (
    <div className="lmtq-root lmtq-form" data-theme={theme} role="alert" aria-labelledby={id}>
      <h2 id={id}>This form can't be shown</h2>
      {messages.map((message) => (
        <p key={message}>{message}</p>
      ))}
    </div>
  )
}

const RECORD_OBJECT = 'Record must be a JSON object'

function startRecord(props: SchemaFormProps): { values: FieldValues; aside: Record<string, unknown>; notes: string[] } {
  const notes: string[] = []
  if (!schemaExpectsObject(props.dataSchema)) notes.push(RECORD_OBJECT)
  if (props.value !== undefined) {
    if (!isRecord(props.value)) {
      if (!notes.includes(RECORD_OBJECT)) notes.push(RECORD_OBJECT)
      return { values: {}, aside: Object.create(null), notes }
    }
    return { values: rhfObject(props.value, notes), aside: Object.create(null), notes }
  }
  if (props.draft !== undefined) {
    notes.push(...unsafeNotes(props.draft))
    const split = splitDraft(props.dataSchema, props.draft)
    notes.push(...split.unplaced.map((name) => `Could not place ${name}`))
    return { values: split.values, aside: split.aside, notes }
  }
  if ((props.mode ?? 'edit') === 'edit') {
    const source = props.defaultValue ?? {}
    if (!isRecord(source)) {
      if (!notes.includes(RECORD_OBJECT)) notes.push(RECORD_OBJECT)
      return { values: {}, aside: Object.create(null), notes }
    }
    return { values: rhfObject(source, notes), aside: Object.create(null), notes }
  }
  const defaults = schemaDefaults(props.dataSchema)
  const values = isRecord(defaults) ? rhfObject(defaults, notes) : {}
  if (props.initialValues !== undefined && !isRecord(props.initialValues)) notes.push('Initial values must be a JSON object')
  if (isRecord(props.initialValues)) {
    const model = getFormModel({
      dataSchema: props.dataSchema,
      uiSchema: props.uiSchema,
      mode: 'submit',
      widgets: Object.keys(props.widgets ?? {}),
      displays: Object.keys(props.displayTypes ?? {}),
    })
    for (const key of Object.keys(props.initialValues)) {
      if (isUnsafeKey(key)) {
        notes.push(`This field name is not allowed (${key})`)
        continue
      }
      const field = model.ok ? model.fields.find((item) => item.name === key && !item.pointer.slice(1).includes('/')) : undefined
      if (!field) {
        notes.push(`Could not place ${key}`)
        continue
      }
      if (field.schemaReadOnly) {
        notes.push(`Initial value for read-only field ${field.label} was ignored`)
        continue
      }
      values[key] = plainCopy(readOwn(props.initialValues, key))
    }
  }
  return { values, aside: Object.create(null), notes }
}

function schemaExpectsObject(schema: unknown): boolean {
  if (!isRecord(schema)) return true
  if (schema.type === 'object') return true
  if (Array.isArray(schema.type) && schema.type.includes('object')) return true
  if (isRecord(schema.properties) || Array.isArray(schema.allOf)) return true
  if (typeof schema.$ref === 'string') return true
  return false
}

function rhfObject(value: unknown, notes: string[]): FieldValues {
  const copy = plainCopy(value)
  const out: FieldValues = {}
  if (!isRecord(copy)) return out
  for (const key of Object.keys(copy)) {
    if (isUnsafeKey(key)) {
      notes.push(`This field name is not allowed (${key})`)
      continue
    }
    out[key] = readOwn(copy, key)
  }
  return out
}

function unsafeNotes(value: unknown): string[] {
  return unsafeErrors(value).map((error) => `This field name is not allowed (${String(error.params.key)})`)
}

function draftPayload(values: unknown, aside: Record<string, unknown>): unknown {
  const out = plainCopy(values)
  if (!isRecord(out)) return out
  for (const key of Object.keys(aside)) {
    Object.defineProperty(out, key, { value: readOwn(aside, key), enumerable: true, writable: true, configurable: true })
  }
  return out
}

function focusPointer(pointer: string | undefined, lines: Map<string, (index: number) => void>) {
  if (!pointer || typeof document === 'undefined') return
  for (const [linePointer, scroll] of lines) {
    const prefix = `${linePointer}/`
    if (!pointer.startsWith(prefix)) continue
    const indexText = pointer.slice(prefix.length).split('/')[0] ?? ''
    if (/^[0-9]+$/.test(indexText)) scroll(Number(indexText))
  }
  const token = pointer.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  const focus = (attempt: number) => {
    if (typeof document === 'undefined') return
    const node = document.querySelector(`[data-pointer="${token}"] input, [data-pointer="${token}"] textarea, [data-pointer="${token}"] select`)
    if (node instanceof HTMLElement) {
      node.focus()
      return
    }
    if (attempt < 24) window.setTimeout(() => focus(attempt + 1), 0)
  }
  window.setTimeout(() => focus(0), 0)
}

function sourceErrors(sources: unknown[], maxBytes: number): string[] {
  const messages: string[] = []
  for (const source of sources) {
    if (source === undefined) continue
    const gated = gateRecord(source, maxBytes, () => true)
    if (gated.errors.length > 0) messages.push(...gated.errors.map((error) => error.message))
  }
  return messages
}

function errorText(error: SchemaError): string {
  const key = error.params.key
  if (typeof key === 'string' && !error.message.includes(key)) return `${error.message} (${key})`
  return error.message
}

function recordApi(
  record: unknown,
  methods: { getValues: (name: 'record') => unknown; setValue: (name: 'record', value: unknown, options: { shouldDirty: boolean; shouldTouch: boolean }) => void },
  lines: { current: Map<string, (index: number) => void> },
): RecordApi {
  return {
    record,
    readRecord() {
      return methods.getValues('record')
    },
    setPointer(pointer, value) {
      const current = methods.getValues('record')
      const next = plainCopy(current ?? {})
      writePath(next, pointer, value)
      methods.setValue('record', toFormValue(next), { shouldDirty: true, shouldTouch: true })
    },
    registerLine(pointer, scrollTo) {
      lines.current.set(pointer, scrollTo)
      return () => {
        lines.current.delete(pointer)
      }
    },
    scrollLine(pointer, index) {
      lines.current.get(pointer)?.(index)
    },
  }
}

export { clearFormModelCache }
