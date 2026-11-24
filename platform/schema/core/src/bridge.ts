import { zodJitlessReady } from './zod-jitless.js'
import { z } from 'zod'
import { findUnsafeKeys } from './unsafe.js'
import { utf8Length } from './utf8.js'

/** postMessage bodies are capped before schema validation (S-7). */
export const BRIDGE_MAX_BYTES = 1024 * 1024

if (!zodJitlessReady) throw new Error('Zod jitless flag was not set')

const EXACT_ORIGIN = /^https?:\/\/(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::[0-9]{1,5})?$/

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const sourceId = z.string().min(1).max(120)
const columnName = z.string().min(1).max(200)
const roleSchema = z.enum(['designer', 'form', 'grid'])
const jsonObject = z.record(z.string(), z.unknown())

const filterSchema = z
  .object({
    column: columnName,
    op: z.literal('eq'),
    value: z.union([z.string().max(500), z.number().finite(), z.boolean()]),
  })
  .strict()

const searchPayload = z
  .object({
    op: z.literal('search'),
    source: sourceId,
    requestId: idSchema,
    query: z.string().max(200),
    filters: z.array(filterSchema).max(1),
    paging: z
      .object({
        limit: z.union([z.literal(10), z.literal(25), z.literal(50)]),
        cursor: z.string().max(200).optional(),
      })
      .strict(),
    columns: z.array(columnName).max(20).optional(),
  })
  .strict()

const getPayload = z
  .object({
    op: z.literal('getByKey'),
    source: sourceId,
    requestId: idSchema,
    keys: z.array(z.union([z.string().max(200), z.number().finite()])).max(200),
    valueColumn: columnName,
    columns: z.array(columnName).max(20).optional(),
  })
  .strict()

const rowSchema = z
  .object({
    key: z.union([z.string().max(200), z.number().finite()]),
    values: jsonObject,
  })
  .strict()

const lookupOk = z
  .object({
    requestId: idSchema,
    op: z.enum(['search', 'getByKey']),
    ok: z.literal(true),
    rows: z.array(rowSchema).max(50),
    nextCursor: z.string().max(200).optional(),
    minQueryLength: z.number().int().min(0).max(100).optional(),
  })
  .strict()

const lookupFail = z
  .object({
    requestId: idSchema,
    op: z.enum(['search', 'getByKey']),
    ok: z.literal(false),
    code: z.enum(['rejected', 'unavailable']),
  })
  .strict()

const documentPayload = z
  .object({
    dataSchema: jsonObject,
    uiSchema: jsonObject.optional(),
    gridLayout: jsonObject.optional(),
    gridLayouts: z.record(z.string().min(1).max(80), jsonObject).optional(),
  })
  .strict()

const savedOk = z.object({ ok: z.literal(true) }).strict()
const savedFail = z.object({ ok: z.literal(false), message: z.string().max(200) }).strict()

const submitPayload = z
  .object({
    record: z.unknown(),
    definitionId: z.string().max(200).optional(),
    revision: z.number().int().nonnegative().optional(),
    contentHash: z.string().max(128).optional(),
    draftId: z.string().max(200).optional(),
    token: z.string().max(2000).optional(),
    honeypot: z.string().max(500).optional(),
    elapsedMs: z.number().finite().nonnegative(),
  })
  .strict()

const submittedOk = z.object({ ok: z.literal(true) }).strict()
const submittedFail = z
  .object({
    ok: z.literal(false),
    errors: z
      .array(
        z
          .object({
            pointer: z.string().max(500),
            keyword: z.string().max(80),
            message: z.string().max(500),
          })
          .strict(),
      )
      .max(100),
  })
  .strict()

const sourceDescriptor = z
  .object({
    id: sourceId,
    label: z.string().min(1).max(80),
    minQueryLength: z.number().int().min(0).max(100).optional(),
  })
  .strict()

const bridgeMessageSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('lmtq:ready'),
      version: z.literal(1),
      id: idSchema,
      payload: z.object({ role: roleSchema }).strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('lmtq:init'),
      version: z.literal(1),
      id: idSchema,
      payload: z
        .object({
          role: roleSchema,
          theme: z.enum(['light', 'dark', 'system']).optional(),
          locale: z.string().min(2).max(35).optional(),
          engine: z.enum(['ajv', 'interpreter']).optional(),
          dataSchema: jsonObject,
          uiSchema: jsonObject.optional(),
          gridLayout: jsonObject.optional(),
          sources: z.array(sourceDescriptor).max(50).optional(),
        })
        .strict(),
    })
    .strict(),
  z.object({ type: z.literal('lmtq:change'), version: z.literal(1), id: idSchema, payload: documentPayload }).strict(),
  z.object({ type: z.literal('lmtq:save'), version: z.literal(1), id: idSchema, payload: documentPayload }).strict(),
  z
    .object({
      type: z.literal('lmtq:saved'),
      version: z.literal(1),
      id: idSchema,
      payload: z.union([savedOk, savedFail]),
    })
    .strict(),
  z
    .object({
      type: z.literal('lmtq:lookup'),
      version: z.literal(1),
      id: idSchema,
      payload: z.discriminatedUnion('op', [searchPayload, getPayload]),
    })
    .strict(),
  z
    .object({
      type: z.literal('lmtq:lookup-result'),
      version: z.literal(1),
      id: idSchema,
      payload: z.union([lookupOk, lookupFail]),
    })
    .strict(),
  z.object({ type: z.literal('lmtq:submit'), version: z.literal(1), id: idSchema, payload: submitPayload }).strict(),
  z
    .object({
      type: z.literal('lmtq:submitted'),
      version: z.literal(1),
      id: idSchema,
      payload: z.union([submittedOk, submittedFail]),
    })
    .strict(),
])

export type BridgeMessage = z.infer<typeof bridgeMessageSchema>

export interface InboundBridgeEvent {
  origin: string
  source: unknown
  data: unknown
}

export type BridgeRejectReason = 'origin' | 'source' | 'size' | 'shape' | 'unsafe'

export type BridgeReceive =
  | { ok: true; message: BridgeMessage }
  | { ok: false; reason: BridgeRejectReason; key?: string }

export interface BridgeSender {
  postMessage(data: unknown, targetOrigin: string): void
}

/** An origin is scheme, host, and optional port. Wildcards, paths, and userinfo do not match. */
export function isExactOrigin(origin: string): boolean {
  return EXACT_ORIGIN.test(origin)
}

/**
 * Exact allow-list membership. Prefix, substring, and wildcard entries never match,
 * including an entry of `"*"`.
 */
export function originAllowed(origin: string, allow: readonly string[]): boolean {
  if (!isExactOrigin(origin)) return false
  for (const entry of allow) {
    if (!isExactOrigin(entry)) continue
    if (entry === origin) return true
  }
  return false
}

/** Throws when `targetOrigin` is not an exact http(s) origin. `"*"` is refused. */
export function assertTargetOrigin(origin: string): string {
  if (!isExactOrigin(origin)) {
    throw new TypeError('targetOrigin must be an exact http(s) origin')
  }
  return origin
}

/**
 * Byte size is decided before JSON.parse, unsafe-key walk, or schema validation.
 * A string over the cap is `size` even when it is not JSON.
 */
export function acceptBridgeData(data: unknown, maxBytes: number = BRIDGE_MAX_BYTES): BridgeReceive {
  let value = data
  if (typeof value === 'string') {
    if (utf8Length(value) > maxBytes) return { ok: false, reason: 'size' }
    try {
      value = JSON.parse(value) as unknown
    } catch {
      return { ok: false, reason: 'shape' }
    }
  }
  let encoded: string
  try {
    const text = JSON.stringify(value)
    if (typeof text !== 'string') return { ok: false, reason: 'shape' }
    encoded = text
  } catch {
    return { ok: false, reason: 'shape' }
  }
  if (utf8Length(encoded) > maxBytes) return { ok: false, reason: 'size' }
  const unsafe = findUnsafeKeys(value)
  const hit = unsafe[0]
  if (hit) return { ok: false, reason: 'unsafe', key: hit.key }
  const parsed = bridgeMessageSchema.safeParse(value)
  if (!parsed.success) return { ok: false, reason: 'shape' }
  return { ok: true, message: parsed.data }
}

/** Origin, then source, then the same payload schema for every message type. */
export function receiveBridgeMessage(
  event: InboundBridgeEvent,
  options: { allowOrigins: readonly string[]; source: unknown },
): BridgeReceive {
  if (!originAllowed(event.origin, options.allowOrigins)) return { ok: false, reason: 'origin' }
  if (event.source == null || event.source !== options.source) return { ok: false, reason: 'source' }
  return acceptBridgeData(event.data)
}

/** Sends a schema-valid message. The target origin is never `"*"`. */
export function postBridgeMessage(target: BridgeSender, message: BridgeMessage, targetOrigin: string): void {
  const origin = assertTargetOrigin(targetOrigin)
  const accepted = acceptBridgeData(message)
  if (!accepted.ok) {
    throw new TypeError('Refusing to send a bridge message that fails the schema')
  }
  target.postMessage(accepted.message, origin)
}
