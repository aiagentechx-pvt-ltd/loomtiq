import { useEffect, useRef, useState } from 'react'
import { ConfigProvider } from 'antd'
import type { BridgeMessage } from '@loomtiq/schema-core'
import { SchemaForm, type SchemaFormProps } from '@loomtiq/schema-form'
import { createProxiedSource, openGuestBridge, type AttachedBridge } from './embed.js'

type InitPayload = Extract<BridgeMessage, { type: 'lmtq:init' }>['payload']

function withoutEmpty(payload: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(payload)) {
    if (payload[key] !== undefined) out[key] = payload[key]
  }
  return out
}

/** Page bootstrap for the iframe. It posts `lmtq:submit` only from the form's `onSubmit`. */
export function EmbedGuest(props: {
  parentOrigin: string
  allowOrigins: readonly string[]
  beforeSubmit?: SchemaFormProps['beforeSubmit']
  honeypot?: boolean
}) {
  const bridgeRef = useRef<AttachedBridge | null>(null)
  const [init, setInit] = useState<InitPayload | null>(null)
  useEffect(() => {
    let stopped = false
    const bridge = openGuestBridge({
      parentOrigin: props.parentOrigin,
      allowOrigins: props.allowOrigins,
      onMessage(message) {
        if (message.type !== 'lmtq:init') return
        stopped = true
        setInit(message.payload)
      },
    })
    bridgeRef.current = bridge
    const sendReady = () => {
      if (stopped) return
      bridge.send({ type: 'lmtq:ready', version: 1, id: 'ready', payload: { role: 'form' } })
    }
    sendReady()
    const timer = window.setInterval(sendReady, 100)
    return () => {
      stopped = true
      window.clearInterval(timer)
      bridge.dispose()
      bridgeRef.current = null
    }
  }, [props.parentOrigin, props.allowOrigins.join('\n')])
  if (!init || !bridgeRef.current) return <p>Waiting for the host</p>
  const bridge = bridgeRef.current
  const sources = init.sources?.map((source) => createProxiedSource(bridge, source))
  return (
    <ConfigProvider theme={{ cssVar: { key: 'lmtq' } }}>
    <SchemaForm
      dataSchema={init.dataSchema}
      uiSchema={init.uiSchema ?? {}}
      mode="submit"
      engine={init.engine ?? 'interpreter'}
      dataSources={sources}
      label="Embedded form"
      beforeSubmit={props.beforeSubmit}
      honeypot={props.honeypot}
      onSubmit={(record, meta) => {
        bridge.send({
          type: 'lmtq:submit',
          version: 1,
          id: 'submit',
          payload: withoutEmpty({
            record,
            elapsedMs: meta.elapsedMs,
            definitionId: meta.definitionId,
            revision: meta.revision,
            contentHash: meta.contentHash,
            draftId: meta.draftId,
            token: meta.token,
            honeypot: meta.honeypot,
          }) as Extract<BridgeMessage, { type: 'lmtq:submit' }>['payload'],
        })
      }}
    />
    </ConfigProvider>
  )
}
