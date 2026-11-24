import type { ComponentType } from 'react'
import type { SchemaDataSource, SchemaError } from '@loomtiq/schema-core'

export interface HostWidgetProps {
  id: string
  name: string
  label: string
  value: unknown
  onChange: (value: unknown) => void
  readOnly: boolean
  disabled: boolean
  required: boolean
  schema: Record<string, unknown>
  placeholder?: string
  invalid: boolean
}

export interface HostDisplayProps {
  value: unknown
  schema: Record<string, unknown>
  locale?: string
}

export interface FormAction {
  id: string
  label: string
  /** Destructive actions arm, then confirm with Enter (S-3). */
  destructive?: boolean
}

export interface FormAnnotation {
  pointer: string
  text: string
  /** Absent notes use the info tone. */
  tone?: 'info' | 'warn' | 'error'
  /** Short label rendered as plain text. */
  source?: string
  /** Host data for `onAnnotationActivate`. It is not rendered. */
  ref?: object
}

export interface LineCommit {
  /** Array pointer, such as `/lines`. */
  pointer: string
  index: number
  rowKey: string
  rowVersion?: unknown
  value: Record<string, unknown>
  /** Field pointers changed in this row, such as `/batch_no`. */
  changed: string[]
}

export type LineCommitResult =
  | { ok: true; row?: Record<string, unknown> }
  | { ok: false; errors?: readonly SchemaError[]; message?: string }

export interface FormSubmitMeta {
  definitionId?: string
  revision?: number
  contentHash?: string
  elapsedMs: number
  draftId?: string
  token?: string
  honeypot?: string
}

export interface FormChangeState {
  dirty: boolean
}

export interface SchemaFormProps {
  dataSchema: unknown
  uiSchema: unknown
  /** `edit` compares against `before`. `submit` creates a record. */
  mode?: 'edit' | 'submit'
  /** Current record. When set, the form shows this record. */
  value?: unknown
  /** Edit mode record used when `value` is omitted. */
  defaultValue?: unknown
  /** Edit mode record the read-only check compares against. Defaults to the initial record. */
  before?: unknown
  /** Submit mode values for editable fields, such as a signed-in email. */
  initialValues?: unknown
  draft?: unknown
  serverErrors?: readonly { pointer: string; keyword: string; message: string; params: Record<string, unknown> }[]
  annotations?: readonly FormAnnotation[]
  /** Called when the user activates an annotation. Absent annotations stay text. */
  onAnnotationActivate?: (annotation: FormAnnotation) => void
  /**
   * Saves one line. Absent means the line grid has no per-row save.
   * `{ ok: false }` keeps that row's edits.
   */
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- a host callback may return nothing
  onLineCommit?: (commit: LineCommit) => void | Promise<LineCommitResult>
  onSubmit?: (record: unknown, meta: FormSubmitMeta) => void | Promise<void>
  onChange?: (record: unknown, state: FormChangeState) => void
  onSaveDraft?: (partial: unknown) => void | Promise<void>
  autosaveMs?: number
  definitionId?: string
  revision?: number
  contentHash?: string
  draftId?: string
  beforeSubmit?: (record: unknown) => Promise<{ token?: string } | false>
  honeypot?: boolean
  actions?: readonly FormAction[]
  onAction?: (id: string) => void
  locale?: string
  theme?: 'light' | 'dark'
  widgets?: Record<string, ComponentType<HostWidgetProps>>
  displayTypes?: Record<string, ComponentType<HostDisplayProps>>
  dataSources?: readonly SchemaDataSource[]
  formats?: Readonly<Record<string, RegExp>>
  regExp?: (pattern: string, flags: string) => RegExp
  /** `interpreter` keeps validation eval-free under a strict CSP. */
  engine?: 'ajv' | 'interpreter'
  maxRecordBytes?: number
  label?: string
}
