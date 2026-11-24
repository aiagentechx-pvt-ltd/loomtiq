/** Document and record ceilings. */
export const LIMITS = {
  maxPropertiesTotal: 500,
  maxPropertiesPerObject: 200,
  maxEnumValues: 500,
  maxDepth: 5,
  /** Record walks are iterative and stop here so a deep payload cannot overflow the stack. */
  maxRecordDepth: 32,
  maxSchemaBytes: 256 * 1024,
  maxRecordBytes: 2 * 1024 * 1024,
  maxArrayRows: 1000,
  maxPatternLength: 300,
  maxMessageLength: 200,
  maxLabelLength: 80,
  maxHelpLength: 500,
  maxPlaceholderLength: 120,
  validatorCacheSize: 200,
  maxTagRules: 30,
  maxExtraColumns: 4,
  maxSourceIdLength: 120,
  /** Most decimal places a money or decimal field may declare. */
  maxDecimalScale: 12,
} as const

export const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype'] as const

export const DRAFT_07 = 'http://json-schema.org/draft-07/schema#'

export const BUILTIN_FORMATS = [
  'binary',
  'byte',
  'date',
  'date-time',
  'double',
  'duration',
  'email',
  'float',
  'hostname',
  'int32',
  'int64',
  'ipv4',
  'ipv6',
  'iso-date-time',
  'iso-time',
  'json-pointer',
  'json-pointer-uri-fragment',
  'password',
  'regex',
  'relative-json-pointer',
  'time',
  'uri',
  'uri-reference',
  'uri-template',
  'url',
  'uuid',
] as const

export const BUILTIN_FORMAT_SET = new Set<string>(BUILTIN_FORMATS)
