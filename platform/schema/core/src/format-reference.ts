import { zodJitlessReady } from './zod-jitless.js'
import { toJSONSchema } from 'zod'
import { LIMITS } from './limits.js'
import { DEFAULT_MESSAGE_KEYWORDS, defaultMessage } from './messages.js'
import { RJSF_UI_KEYS, RJSF_VERSION, RJSF_WIDGETS } from './profile/rjsf-catalog.js'
import { gridLayoutSchema, uiLoomtiqFieldSchema, uiLoomtiqRootSchema, xLoomtiqRootSchema, xLoomtiqSchema } from './schema.js'
import { TIER_B_ANNOTATIONS, TIER_C_KEYWORDS } from './inspect.js'
import { UNSUPPORTED_THEME_TOKENS } from './theme/tokens.js'
import { decimalPattern } from './decimal.js'

if (!zodJitlessReady) throw new Error('Zod jitless flag was not set')

/** Format reference generated from the zod schemas and the profile tables. */
export function renderFormatReference(): string {
  const schemas = [
    ['x-loomtiq (root)', xLoomtiqRootSchema],
    ['x-loomtiq (nested)', xLoomtiqSchema],
    ['ui:loomtiq (root)', uiLoomtiqRootSchema],
    ['ui:loomtiq (field)', uiLoomtiqFieldSchema],
    ['Grid Layout', gridLayoutSchema],
  ] as const
  const blocks = schemas.map(([title, schema]) => {
    const json = toJSONSchema(schema, { target: 'draft-07' })
    return `## ${title}\n\n\`\`\`json\n${JSON.stringify(json, null, 2)}\n\`\`\`\n`
  })
  const messages = DEFAULT_MESSAGE_KEYWORDS.map((keyword) => {
    const sample = { limit: 1, format: 'email', type: 'string', missingProperty: 'name' }
    return `- \`${keyword}\`: ${defaultMessage(keyword, sample)}`
  })
  return [
    '# Schema format reference',
    '',
    'Generated from the zod schemas in `@loomtiq/schema-core`. Do not edit by hand.',
    '',
    'Format version 1 is released. A document with no `x-loomtiq` or `ui:loomtiq` is a plain draft-07 / rjsf pair and is treated as version 1. Migrations between released versions are not in this package.',
    '',
    'Built-in virtual column pointers are `$select` and `$actions`. A host does not register them. `$actions` is the per-row actions column. A layout may place it, hide it, or omit it.',
    '',
    ...blocks,
    ...decimalSection(),
    '## Limits',
    '',
    ...Object.entries(LIMITS).map(([key, value]) => `- \`${key}\`: ${value}`),
    '',
    '## Profile',
    '',
    'Tier C keywords are rejected for rendering and designing (`UNSUPPORTED_KEYWORD`) and do not block storage.',
    '',
    [...TIER_C_KEYWORDS].map((keyword) => `- tier C \`${keyword}\``).join('\n'),
    '',
    [...TIER_B_ANNOTATIONS].map((keyword) => `- tier B \`${keyword}\``).join('\n'),
    '',
    `## rjsf ${RJSF_VERSION} keys`,
    '',
    RJSF_UI_KEYS.map((key) => `- \`${key}\``).join('\n'),
    '',
    '## rjsf widgets',
    '',
    ...Object.entries(RJSF_WIDGETS).map(([type, names]) => `- ${type}: ${names.join(', ')}`),
    '',
    '## Default messages',
    '',
    ...messages,
    '',
    '## Theme',
    '',
    'Colour, radius, spacing and font come from antd tokens through `ConfigProvider`. No stylesheet defines these private variables:',
    '',
    ...UNSUPPORTED_THEME_TOKENS.map((token) => `- \`${token}\``),
    '',
  ].join('\n')
}

function decimalSection(): string[] {
  const example = {
    type: 'string',
    title: 'Unit price',
    pattern: decimalPattern(2),
    'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 },
  }
  return [
    '## Money and decimals',
    '',
    'Money, quantities, rates and every other exact decimal are **decimal strings**, never JSON numbers. The Data Schema declares the field as a string with a canonical pattern, and `x-loomtiq` names the kind and the scale:',
    '',
    '```json',
    JSON.stringify(example, null, 2),
    '```',
    '',
    '- `type` is `money` or `decimal`. `scale` is the number of decimal places, from 0 to ' + LIMITS.maxDecimalScale + '.',
    '- `pattern` must be exactly `decimalPattern(scale)`: `' + decimalPattern(2) + '` for scale 2, with no exponent, no grouping, no leading zeros and no `+`. `signed: false` drops the minus sign (`' + decimalPattern(2, false) + '`).',
    '- A value with more decimal places than the scale is rejected, never rounded. A JSON number where a decimal string is required is rejected by the schema type.',
    '- `type` may be `"string"` or `["string", "null"]`. A decimal field may not carry `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum` or `multipleOf`, because those keywords do nothing on a string.',
    '- `currency` (an ISO 4217 code in the currency table) or `currencyPointer` (a pointer to the field that holds the code) names the currency of a money field. For a fixed currency the scale equals the number of decimal places of that currency.',
    '- Plain `number` and `integer` fields that hold neither money nor a quantity stay JSON numbers.',
    '- Problem codes: `DECIMAL_TYPE`, `DECIMAL_PATTERN`, `DECIMAL_BOUNDS`, `DECIMAL_SCALE`, `UNKNOWN_CURRENCY`.',
    '',
  ]
}
