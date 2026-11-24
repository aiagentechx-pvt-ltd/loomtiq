/** Default messages name no Ajv keyword, except `required`, whose text is fixed. */
const FORMAT_LABELS: Record<string, string> = {
  email: 'email address',
  date: 'date',
  'date-time': 'date and time',
  time: 'time',
  uri: 'URL',
  url: 'URL',
  uuid: 'UUID',
}

export function defaultMessage(keyword: string, params: Record<string, unknown>): string {
  switch (keyword) {
    case 'required':
      return 'Required'
    case 'additionalProperties':
      return 'Not an allowed field'
    case 'minLength':
      return fill('Must be at least {limit} characters', params)
    case 'maxLength':
      return fill('Must be at most {limit} characters', params)
    case 'pattern':
      return 'Does not match the expected form'
    case 'format':
      return formatMessage(params)
    case 'minimum':
      return fill('Must be at least {limit}', params)
    case 'maximum':
      return fill('Must be at most {limit}', params)
    case 'exclusiveMinimum':
      return fill('Must be greater than {limit}', params)
    case 'exclusiveMaximum':
      return fill('Must be less than {limit}', params)
    case 'multipleOf':
      return fill('Must be a multiple of {limit}', params)
    case 'minItems':
      return fill('Must have at least {limit} items', params)
    case 'maxItems':
      return fill('Must have at most {limit} items', params)
    case 'uniqueItems':
      return 'Items must be unique'
    case 'enum':
      return 'Must be one of the allowed values'
    case 'const':
      return 'Must equal the required value'
    case 'type':
      return typeMessage(params)
    case 'dependencies':
      return fill('Also requires {missingProperty}', params)
    case 'minProperties':
      return fill('Must have at least {limit} fields', params)
    case 'maxProperties':
      return fill('Must have at most {limit} fields', params)
    default:
      return 'Value is not valid'
  }
}

export function fill(template: string, params: Record<string, unknown>): string {
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, key: string) => {
    if (!Object.hasOwn(params, key)) return match
    const value = params[key]
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return String(value)
    }
    return match
  })
}

function formatMessage(params: Record<string, unknown>): string {
  const format = typeof params.format === 'string' ? params.format : ''
  const label = FORMAT_LABELS[format] ?? (format || 'value')
  return `Enter a valid ${label}`
}

function typeMessage(params: Record<string, unknown>): string {
  switch (params.type) {
    case 'string':
      return 'Must be text'
    case 'number':
      return 'Must be a number'
    case 'integer':
      return 'Must be a whole number'
    case 'boolean':
      return 'Must be yes or no'
    case 'array':
      return 'Must be a list'
    case 'object':
      return 'Must be a group of fields'
    case 'null':
      return 'Must be empty'
    default:
      return 'Value is not valid'
  }
}

export const DEFAULT_MESSAGE_KEYWORDS = [
  'required',
  'additionalProperties',
  'minLength',
  'maxLength',
  'pattern',
  'format',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minItems',
  'maxItems',
  'uniqueItems',
  'enum',
  'const',
  'type',
  'dependencies',
] as const
