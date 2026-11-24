import { useEffect, useRef, useState } from 'react'
import { openHostBridge } from '@loomtiq/schema-designer/embed'

const dataSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: { name: { type: 'string', title: 'Name', minLength: 1 } },
}

function recordName(record: unknown): string | undefined {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) return undefined
  const name = Object.getOwnPropertyDescriptor(record, 'name')?.value
  return typeof name === 'string' ? name : undefined
}

export function EmbedPage() {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [status, setStatus] = useState('waiting')
  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return undefined
    const origin = window.location.origin
    const bridge = openHostBridge(frame, {
      targetOrigin: origin,
      allowOrigins: [origin],
      onMessage(message) {
        if (message.type === 'lmtq:ready') {
          bridge.send({
            type: 'lmtq:init',
            version: 1,
            id: 'init',
            payload: { role: 'form', engine: 'interpreter', dataSchema },
          })
          setStatus('ready')
        }
        if (message.type === 'lmtq:submit') {
          const name = recordName(message.payload.record)
          if (name) setStatus(name)
        }
      },
    })
    return () => bridge.dispose()
  }, [])
  const parent = window.location.origin
  return (
    <>
      <p id="embed-status">{status}</p>
      <iframe ref={frameRef} title="lmtq embed" src={`/?view=embed-guest&parent=${encodeURIComponent(parent)}`} width={800} height={480} />
    </>
  )
}
