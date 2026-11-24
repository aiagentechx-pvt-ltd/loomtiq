import { describe, expect, it, vi } from 'vitest'
import {
  acceptBridgeData,
  assertTargetOrigin,
  BRIDGE_MAX_BYTES,
  isExactOrigin,
  originAllowed,
  postBridgeMessage,
  receiveBridgeMessage,
  type BridgeMessage,
} from '../src/index.js'

const ready = { type: 'lmtq:ready', version: 1, id: 'ready', payload: { role: 'form' } }

describe('bridge origins', () => {
  it('accepts only exact http and https origins', () => {
    for (const origin of ['https://host.example', 'http://localhost:3000', 'https://host.example:8443']) {
      expect(isExactOrigin(origin), origin).toBe(true)
    }
    for (const origin of ['*', 'https://*', 'https://host.example/path', 'https://user@host.example', 'host.example', 'ftp://host.example', '']) {
      expect(isExactOrigin(origin), origin).toBe(false)
    }
  })

  it('matches the allow-list exactly and never by prefix or wildcard', () => {
    const allow = ['https://host.example', '*', 'https://*']
    expect(originAllowed('https://host.example', allow)).toBe(true)
    expect(originAllowed('https://host.example.evil', allow)).toBe(false)
    expect(originAllowed('https://other.example', allow)).toBe(false)
    expect(originAllowed('*', allow)).toBe(false)
    expect(originAllowed('https://host.example', [])).toBe(false)
  })

  it('refuses a wildcard target origin', () => {
    expect(assertTargetOrigin('https://host.example')).toBe('https://host.example')
    expect(() => assertTargetOrigin('*')).toThrow(TypeError)
  })
})

describe('bridge messages', () => {
  it('decides size before parsing and names the reason for each refusal', () => {
    expect(acceptBridgeData('x'.repeat(BRIDGE_MAX_BYTES + 1))).toEqual({ ok: false, reason: 'size' })
    expect(acceptBridgeData({ filler: 'x'.repeat(40) }, 20)).toEqual({ ok: false, reason: 'size' })
    expect(acceptBridgeData('{not json')).toEqual({ ok: false, reason: 'shape' })
    expect(acceptBridgeData(undefined)).toEqual({ ok: false, reason: 'shape' })
    expect(acceptBridgeData({ type: 'lmtq:unknown', version: 1, id: 'x', payload: {} })).toEqual({ ok: false, reason: 'shape' })
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(acceptBridgeData(circular)).toEqual({ ok: false, reason: 'shape' })
  })

  it('rejects an unsafe key at any depth and names it', () => {
    const text = '{"type":"lmtq:ready","version":1,"id":"ready","payload":{"role":"form","__proto__":{"x":1}}}'
    expect(acceptBridgeData(text)).toEqual({ ok: false, reason: 'unsafe', key: '__proto__' })
  })

  it('accepts a schema-valid message as an object or as JSON text', () => {
    expect(acceptBridgeData(ready)).toEqual({ ok: true, message: ready })
    expect(acceptBridgeData(JSON.stringify(ready))).toEqual({ ok: true, message: ready })
  })

  it('checks origin, then source, then the payload', () => {
    const guest = {}
    const options = { allowOrigins: ['https://guest.example'], source: guest }
    expect(receiveBridgeMessage({ origin: 'https://evil.example', source: guest, data: ready }, options)).toEqual({ ok: false, reason: 'origin' })
    expect(receiveBridgeMessage({ origin: 'https://guest.example', source: {}, data: ready }, options)).toEqual({ ok: false, reason: 'source' })
    expect(receiveBridgeMessage({ origin: 'https://guest.example', source: null, data: ready }, options)).toEqual({ ok: false, reason: 'source' })
    expect(receiveBridgeMessage({ origin: 'https://guest.example', source: guest, data: ready }, options)).toEqual({ ok: true, message: ready })
  })

  it('posts only a schema-valid message to an exact origin', () => {
    const target = { postMessage: vi.fn() }
    postBridgeMessage(target, ready as BridgeMessage, 'https://guest.example')
    expect(target.postMessage).toHaveBeenCalledWith(ready, 'https://guest.example')
    expect(() => postBridgeMessage(target, ready as BridgeMessage, '*')).toThrow(TypeError)
    expect(() => postBridgeMessage(target, { type: 'lmtq:ready' } as unknown as BridgeMessage, 'https://guest.example')).toThrow(/schema/)
    expect(target.postMessage).toHaveBeenCalledTimes(1)
  })
})
