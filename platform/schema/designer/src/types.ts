import type { ComponentType } from 'react'
import type { SchemaDataSource, SchemaProblem, Tier } from '@loomtiq/schema-core'
import type { HostDisplayProps, HostWidgetProps } from '@loomtiq/schema-form'
import type { DesignerMessageKey } from './messages.js'

export const BUILTIN_FIELD_TYPES = [
  'text',
  'longText',
  'number',
  'integer',
  'boolean',
  'date',
  'dateTime',
  'email',
  'url',
  'select',
  'money',
  'decimal',
  'lookup',
  'lines',
] as const

export type BuiltInFieldType = (typeof BUILTIN_FIELD_TYPES)[number]

export type JsonType = 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object'

/** Closed option fields. The designer does not take a Zod schema. */
export interface OptionField {
  name: string
  label: string
  type: 'string' | 'number' | 'boolean'
}

export interface HostWidget {
  label: string
  appliesTo: readonly JsonType[]
  component: ComponentType<HostWidgetProps>
  optionsSchema?: readonly OptionField[]
  rjsfName?: boolean
}

export interface HostDisplay {
  label: string
  appliesTo: readonly JsonType[]
  component: ComponentType<HostDisplayProps>
  optionsSchema?: readonly OptionField[]
}

export interface PaletteFieldType {
  name: string
  label: string
  preset: {
    base: 'string' | 'number' | 'integer' | 'boolean'
    pattern?: string
    format?: string
    widget?: string
    schemaWidget?: string
  }
}

export interface VirtualColumn {
  id: string
  label: string
  /** JSON type of the computed value. Untyped columns are edited as strings. */
  type?: JsonType
}

export interface DesignerDoc {
  dataSchema: Record<string, unknown>
  uiSchema: Record<string, unknown>
  gridLayouts?: Record<string, unknown>
}

export interface GridDesignerDoc {
  dataSchema: Record<string, unknown>
  gridLayout: Record<string, unknown>
}

export interface DesignerState {
  valid: boolean
  errors: SchemaProblem[]
  warnings: SchemaProblem[]
  dirty: boolean
  tier: Tier
}

export type { DesignerMessageKey } from './messages.js'

export interface FormDesignerProps {
  defaultValue: DesignerDoc
  schemaMode?: 'free' | 'fixed'
  mode?: 'edit' | 'readOnly' | 'preview'
  onChange?: (doc: DesignerDoc, state: DesignerState) => void
  onSave?: (doc: DesignerDoc) => Promise<void> | void
  onValidationChange?: (state: DesignerState) => void
  theme?: 'light' | 'dark' | 'system'
  locale?: string
  messages?: Partial<Record<DesignerMessageKey, string>>
  dataSources?: readonly SchemaDataSource[]
  widgets?: Record<string, HostWidget>
  displayTypes?: Record<string, HostDisplay>
  palette?: { fieldTypes?: readonly PaletteFieldType[]; hide?: readonly BuiltInFieldType[] }
  virtualColumns?: readonly VirtualColumn[]
  sampleData?: readonly unknown[]
  portalContainer?: HTMLElement
  classPrefix?: string
  /** Host flag for public forms. Public forms get the extra warnings. */
  audience?: 'public' | 'internal'
  /**
   * Host-side verification notes keyed by JSON pointer.
   * A public email field warns only when its note is missing or blank.
   */
  verificationNotes?: Readonly<Record<string, string>>
  /** Host hides the purpose control and keeps the document value. */
  hidePurpose?: boolean
  /** Passed to the submit-purpose preview so the draft button is real. */
  onSaveDraft?: (partial: unknown) => void | Promise<void>
  /** Stricter than the designer property-name pattern. */
  namePattern?: string
  /** Host linear-time regex, used only to try a pattern against a sample (S-5). */
  regExp?: (pattern: string, flags: string) => RegExp
  /** Passed to the preview form. `interpreter` is the strict-CSP engine. */
  engine?: 'ajv' | 'interpreter'
}

export interface GridDesignerProps {
  defaultValue: GridDesignerDoc
  schemaMode?: 'free' | 'fixed'
  mode?: 'edit' | 'readOnly' | 'preview'
  onChange?: (doc: GridDesignerDoc, state: DesignerState) => void
  onSave?: (doc: GridDesignerDoc) => Promise<void> | void
  onValidationChange?: (state: DesignerState) => void
  theme?: 'light' | 'dark' | 'system'
  locale?: string
  messages?: Partial<Record<DesignerMessageKey, string>>
  dataSources?: readonly SchemaDataSource[]
  widgets?: Record<string, HostWidget>
  displayTypes?: Record<string, HostDisplay>
  palette?: { fieldTypes?: readonly PaletteFieldType[]; hide?: readonly BuiltInFieldType[] }
  virtualColumns?: readonly VirtualColumn[]
  sampleData?: readonly unknown[]
  portalContainer?: HTMLElement
  classPrefix?: string
  audience?: 'public' | 'internal'
  verificationNotes?: Readonly<Record<string, string>>
  namePattern?: string
  /** Accepted so a host can pass the same props. The grid designer does not compile patterns. */
  regExp?: (pattern: string, flags: string) => RegExp
}
