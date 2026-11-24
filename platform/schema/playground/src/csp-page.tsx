import { useState } from 'react'
import { FormDesigner } from '@loomtiq/schema-designer/form'
import { blankDocument } from '@loomtiq/schema-designer'
import { SchemaForm } from '@loomtiq/schema-form'

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: { name: { type: 'string', title: 'Name', minLength: 1 } },
}

/** Designer and form on the eval-free engine, for a host CSP of script-src 'self'. */
export function CspPage() {
  const [saved, setSaved] = useState(false)
  return (
    <>
      <div style={{ width: 1280 }}>
        <FormDesigner defaultValue={blankDocument()} engine="interpreter" />
      </div>
      <SchemaForm
        dataSchema={schema}
        uiSchema={{}}
        mode="submit"
        engine="interpreter"
        label="CSP form"
        onSubmit={() => setSaved(true)}
      />
      {saved ? <p>Saved</p> : null}
    </>
  )
}
