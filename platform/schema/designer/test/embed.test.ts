import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { acceptBridgeData, BRIDGE_MAX_BYTES } from '@loomtiq/schema-core'
import { attachBridge, createProxiedSource, postBridgeMessage, type BridgePort, type InboundBridgeEvent } from '../src/embed.js'

const guest = {}
const origin = 'https://guest.example'

function ready(extra?: Record<string, unknown>) {
  return { type: 'lmtq:ready', version: 1, id: 'ready', payload: { role: 'form' }, ...extra }
}

function portOf(posted: [unknown, string][]) {
  const listeners: ((event: InboundBridgeEvent) => void)[] = []
  const port: BridgePort = {
    postMessage(data, targetOrigin) {
      posted.push([data, targetOrigin])
    },
    subscribe(listener) {
      listeners.push(listener)
      return () => {
        const index = listeners.indexOf(listener)
        if (index >= 0) listeners.splice(index, 1)
      }
    },
  }
  return {
    port,
    deliver(event: InboundBridgeEvent) {
      for (const listener of [...listeners]) listener(event)
    },
  }
}

describe('iframe bridge', () => {
  it('ignores a non-allow-listed origin', () => {
    const posted: [unknown, string][] = []
    const received: unknown[] = []
    const { port, deliver } = portOf(posted)
    attachBridge({
      port,
      allowOrigins: [origin],
      source: guest,
      targetOrigin: origin,
      onMessage(message) {
        received.push(message)
      },
    })
    const samples = [
      'https://guest.example.evil',
      'https://guest.example/path',
      'https://evil.example',
      'http://guest.example',
      '*',
      'https://*',
    ]
    for (const sample of samples) {
      deliver({ origin: sample, source: guest, data: ready() })
    }
    deliver({ origin, source: guest, data: ready() })
    expect(received).toHaveLength(1)
  })

  it('ignores a message from the wrong window', () => {
    const received: unknown[] = []
    const { port, deliver } = portOf([])
    attachBridge({
      port,
      allowOrigins: [origin],
      source: guest,
      targetOrigin: origin,
      onMessage(message) {
        received.push(message)
      },
    })
    deliver({ origin, source: {}, data: ready() })
    deliver({ origin, source: null, data: ready() })
    expect(received).toEqual([])
    deliver({ origin, source: guest, data: ready() })
    expect(received).toHaveLength(1)
  })

  it('rejects unknown types, extra fields, and malformed lookup or submit payloads', () => {
    const base = { version: 1, id: 'm1' }
    expect(acceptBridgeData({ ...base, type: 'lmtq:nope', payload: {} }).ok).toBe(false)
    expect(acceptBridgeData(ready({ extra: true })).ok).toBe(false)
    expect(acceptBridgeData({ ...base, type: 'lmtq:ready', payload: { role: 'nope' } }).ok).toBe(false)
    expect(
      acceptBridgeData({
        ...base,
        type: 'lmtq:lookup',
        payload: { op: 'search', source: 'dataset:1', requestId: 'm1', query: 'a', filters: [], paging: { limit: 10 }, extra: true },
      }).ok,
    ).toBe(false)
    expect(
      acceptBridgeData({
        ...base,
        type: 'lmtq:submit',
        payload: { record: { name: 'Alpha' }, elapsedMs: 1, extra: true },
      }).ok,
    ).toBe(false)
    const lookup = acceptBridgeData({
      ...base,
      type: 'lmtq:lookup',
      payload: { op: 'getByKey', source: 'dataset:1', requestId: 'm2', keys: ['A'], valueColumn: 'id' },
    })
    const submit = acceptBridgeData({
      ...base,
      type: 'lmtq:submit',
      payload: { record: { name: 'Alpha' }, elapsedMs: 4 },
    })
    expect(lookup.ok && lookup.message.type).toBe('lmtq:lookup')
    expect(submit.ok && submit.message.type).toBe('lmtq:submit')
    const received: string[] = []
    const { port, deliver } = portOf([])
    attachBridge({
      port,
      allowOrigins: [origin],
      source: guest,
      targetOrigin: origin,
      onMessage(message) {
        received.push(message.type)
      },
    })
    deliver({ origin: 'https://guest.example.evil', source: guest, data: submit.ok ? submit.message : ready() })
    deliver({ origin, source: guest, data: { ...base, type: 'lmtq:submit', payload: { record: {}, elapsedMs: 1, extra: 1 } } })
    deliver({ origin, source: guest, data: lookup.ok ? lookup.message : ready() })
    expect(received).toEqual(['lmtq:lookup'])
  })

  it('decides byte size before parsing a message', () => {
    const huge = 'x'.repeat(BRIDGE_MAX_BYTES + 1)
    expect(acceptBridgeData(huge)).toEqual({ ok: false, reason: 'size' })
    const named = acceptBridgeData({ type: 'lmtq:ready', version: 1, id: 'm1', payload: { role: 'form', constructor: 1 } })
    expect(named.ok).toBe(false)
    if (!named.ok) expect(named.key).toBe('constructor')
  })

  it('refuses a wildcard targetOrigin', () => {
    const posted: [unknown, string][] = []
    expect(() =>
      postBridgeMessage(
        { postMessage(data, targetOrigin) { posted.push([data, targetOrigin]) } },
        { type: 'lmtq:ready', version: 1, id: 'ready', payload: { role: 'form' } },
        '*',
      ),
    ).toThrow(/exact http/)
    expect(posted).toEqual([])
    const { port } = portOf(posted)
    expect(() =>
      attachBridge({ port, allowOrigins: [origin], source: guest, targetOrigin: '*', onMessage() {} }),
    ).toThrow(/exact http/)
    const bridge = attachBridge({
      port,
      allowOrigins: [origin],
      source: guest,
      targetOrigin: origin,
      onMessage() {},
    })
    bridge.send({ type: 'lmtq:ready', version: 1, id: 'ready', payload: { role: 'grid' } })
    expect(posted[0]?.[1]).toBe(origin)
    const source = readFileSync(new URL('../src/embed.ts', import.meta.url), 'utf8')
    expect(source.includes("'*'")).toBe(false)
    expect(source.includes('"*"')).toBe(false)
    expect(source.match(/\.postMessage\(/g)).toHaveLength(1)
  })

  it('resolves a proxied lookup only after the same origin and source check', async () => {
    const posted: [unknown, string][] = []
    const { port, deliver } = portOf(posted)
    const bridge = attachBridge({
      port,
      allowOrigins: [origin],
      source: guest,
      targetOrigin: origin,
      onMessage() {},
    })
    const source = createProxiedSource(bridge, { id: 'dataset:1', label: 'Suppliers' })
    await expect(source.listColumns()).rejects.toThrow(/column list/)
    const pending = source.getByKey(['A'], { valueColumn: 'id' })
    const forged = {
      type: 'lmtq:lookup-result',
      version: 1,
      id: 'bad',
      payload: { requestId: 'm1', op: 'getByKey', ok: true, rows: [{ key: 'A', values: { name: 'Forged' } }] },
    }
    deliver({ origin: 'https://guest.example.evil', source: guest, data: forged })
    deliver({ origin, source: {}, data: forged })
    let settled = false
    void pending.then(() => {
      settled = true
    })
    await vi.waitFor(() => expect(posted.length).toBeGreaterThan(0))
    expect(settled).toBe(false)
    const requestId = (posted[0]?.[0] as { payload: { requestId: string } }).payload.requestId
    deliver({
      origin,
      source: guest,
      data: {
        type: 'lmtq:lookup-result',
        version: 1,
        id: 'ok',
        payload: { requestId, op: 'getByKey', ok: true, rows: [{ key: 'A', values: { name: 'Northwind' } }] },
      },
    })
    await expect(pending).resolves.toEqual([{ key: 'A', values: { name: 'Northwind' } }])
    expect(posted[0]?.[1]).toBe(origin)
  })
})
