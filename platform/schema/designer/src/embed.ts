import {
  assertTargetOrigin,
  postBridgeMessage,
  receiveBridgeMessage,
  type BridgeMessage,
  type BridgeSender,
  type InboundBridgeEvent,
} from '@loomtiq/schema-core'
import type { SchemaDataSource, LookupFilter, LookupKey, LookupPage, LookupPaging, LookupRow } from '@loomtiq/schema-core'

export type {
  BridgeMessage,
  BridgeReceive,
  BridgeSender,
  InboundBridgeEvent,
} from '@loomtiq/schema-core'
export {
  acceptBridgeData,
  assertTargetOrigin,
  BRIDGE_MAX_BYTES,
  isExactOrigin,
  originAllowed,
  postBridgeMessage,
  receiveBridgeMessage,
} from '@loomtiq/schema-core'

type LookupPayload = Extract<BridgeMessage, { type: 'lmtq:lookup' }>['payload']
type LookupResult = Extract<BridgeMessage, { type: 'lmtq:lookup-result' }>['payload']

export interface BridgePort extends BridgeSender {
  subscribe(listener: (event: InboundBridgeEvent) => void): () => void
}

export interface AttachedBridge {
  send(message: BridgeMessage): void
  requestLookup(payload: LookupPayload): Promise<LookupResult>
  dispose(): void
}

const LOOKUP_WAIT_MS = 10_000

let sequence = 0

function nextId(): string {
  sequence += 1
  return `m${sequence}`
}

function expectedSource(source: unknown | (() => unknown)): unknown {
  return typeof source === 'function' ? source() : source
}

/**
 * One listener for every inbound type. Origin, source, and the payload schema
 * are the same check for lookups and `lmtq:submit`.
 */
export function attachBridge(options: {
  port: BridgePort
  allowOrigins: readonly string[]
  source: unknown | (() => unknown)
  targetOrigin: string
  onMessage: (message: BridgeMessage) => void
}): AttachedBridge {
  const origin = assertTargetOrigin(options.targetOrigin)
  const pending = new Map<string, (message: BridgeMessage) => void>()
  const stop = options.port.subscribe((event) => {
    const received = receiveBridgeMessage(event, {
      allowOrigins: options.allowOrigins,
      source: expectedSource(options.source),
    })
    if (!received.ok) return
    if (received.message.type === 'lmtq:lookup-result') {
      pending.get(received.message.payload.requestId)?.(received.message)
    }
    options.onMessage(received.message)
  })
  return {
    send(message) {
      postBridgeMessage(options.port, message, origin)
    },
    requestLookup(payload) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(payload.requestId)
          reject(new Error('Lookup timed out'))
        }, LOOKUP_WAIT_MS)
        pending.set(payload.requestId, (message) => {
          clearTimeout(timer)
          pending.delete(payload.requestId)
          if (message.type !== 'lmtq:lookup-result') return
          resolve(message.payload)
        })
        postBridgeMessage(
          options.port,
          { type: 'lmtq:lookup', version: 1, id: payload.requestId, payload },
          origin,
        )
      })
    },
    dispose() {
      stop()
      pending.clear()
    },
  }
}

function browserPort(target: () => Window | null): BridgePort {
  return {
    postMessage(data, targetOrigin) {
      const windowTarget = target()
      if (!windowTarget) throw new TypeError('Bridge target is not available')
      windowTarget.postMessage(data, targetOrigin)
    },
    subscribe(listener) {
      const wrapped = (event: MessageEvent) => {
        listener({ origin: event.origin, source: event.source, data: event.data })
      }
      window.addEventListener('message', wrapped)
      return () => window.removeEventListener('message', wrapped)
    },
  }
}

export function openHostBridge(
  iframe: HTMLIFrameElement,
  options: { targetOrigin: string; allowOrigins: readonly string[]; onMessage: (message: BridgeMessage) => void },
): AttachedBridge {
  return attachBridge({
    port: browserPort(() => iframe.contentWindow),
    allowOrigins: options.allowOrigins,
    source: () => iframe.contentWindow,
    targetOrigin: options.targetOrigin,
    onMessage: options.onMessage,
  })
}

export function openGuestBridge(options: {
  parentOrigin: string
  allowOrigins: readonly string[]
  onMessage: (message: BridgeMessage) => void
}): AttachedBridge {
  return attachBridge({
    port: browserPort(() => window.parent),
    allowOrigins: options.allowOrigins,
    source: window.parent,
    targetOrigin: options.parentOrigin,
    onMessage: options.onMessage,
  })
}

export function createProxiedSource(
  bridge: Pick<AttachedBridge, 'requestLookup'>,
  descriptor: { id: string; label: string; minQueryLength?: number },
): SchemaDataSource {
  return {
    id: descriptor.id,
    label: descriptor.label,
    minQueryLength: descriptor.minQueryLength,
    listColumns() {
      return Promise.reject(new Error(`Lookup source ${descriptor.id} has no column list across the iframe bridge`))
    },
    async search(query: string, filters: LookupFilter[], paging: LookupPaging, opts?: { columns?: string[] }): Promise<LookupPage> {
      const requestId = nextId()
      const result = await bridge.requestLookup({
        op: 'search',
        source: descriptor.id,
        requestId,
        query,
        filters: filters.map((filter) => ({ column: filter.column, op: 'eq', value: filter.value })),
        paging: paging.cursor ? { limit: paging.limit, cursor: paging.cursor } : { limit: paging.limit },
        ...(opts?.columns ? { columns: [...opts.columns] } : {}),
      })
      if (!result.ok) throw new Error(`Lookup ${result.code}`)
      return { rows: result.rows, nextCursor: result.nextCursor, minQueryLength: result.minQueryLength }
    },
    async getByKey(keys: LookupKey[], opts: { valueColumn: string; columns?: string[] }): Promise<LookupRow[]> {
      const requestId = nextId()
      const result = await bridge.requestLookup({
        op: 'getByKey',
        source: descriptor.id,
        requestId,
        keys: [...keys],
        valueColumn: opts.valueColumn,
        ...(opts.columns ? { columns: [...opts.columns] } : {}),
      })
      if (!result.ok) throw new Error(`Lookup ${result.code}`)
      return result.rows
    },
  }
}

export { nextId }
