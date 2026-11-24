import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Form from '@rjsf/core'
import validator from '@rjsf/validator-ajv8'
import { SchemaForm } from '@loomtiq/schema-form'

export function rjsfMarkup(schema: unknown, uiSchema: unknown, formData: unknown): string {
  return renderToStaticMarkup(
    createElement(Form, {
      schema: schema as never,
      uiSchema: (uiSchema ?? {}) as never,
      formData: formData as never,
      validator,
    }),
  )
}

export function lmtqMarkup(schema: unknown, uiSchema: unknown, formData: unknown): string {
  const hasValue = formData !== undefined && formData !== null
  const record = hasValue && typeof formData === 'object' && !Array.isArray(formData) ? formData : undefined
  return renderToStaticMarkup(
    createElement(SchemaForm, {
      dataSchema: schema,
      uiSchema: uiSchema ?? {},
      mode: 'edit',
      ...(hasValue ? { value: formData } : {}),
      ...(record ? { before: record } : {}),
    }) as ReactElement,
  )
}

export { validator }
