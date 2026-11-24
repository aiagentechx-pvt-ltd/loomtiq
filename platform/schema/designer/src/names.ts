const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/
const EXTENSION_NAME = /^[a-z][A-Za-z0-9]{1,39}$/
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])

/** Designer-created property names. Imported names are not rewritten here. */
export function fieldNameIssue(name: string, stricter?: RegExp): string | undefined {
  if (UNSAFE.has(name)) return `Property name "${name}" is not allowed`
  if (name.startsWith('$')) return `Property name "${name}" is reserved`
  if (!FIELD_NAME.test(name)) {
    return `Property name "${name}" must start with a letter or underscore and use only letters, digits, and underscores`
  }
  if (stricter && !stricter.test(name)) return `Property name "${name}" does not match the host pattern`
  return undefined
}

/** Host widget, display, and palette names. */
export function extensionNameIssue(name: string, builtins: ReadonlySet<string>): string | undefined {
  if (!EXTENSION_NAME.test(name)) return `Name "${name}" must start with a lowercase letter and be 2 to 40 characters`
  if (builtins.has(name)) return `Name "${name}" shadows a built-in`
  return undefined
}

/** Host name patterns are host code, not document patterns (S-5). */
export function compileNamePattern(source: string | undefined): { pattern?: RegExp; error?: string } {
  if (source === undefined || source === '') return {}
  try {
    return { pattern: new RegExp(source) }
  } catch {
    return { error: 'Host name pattern is not a valid regular expression' }
  }
}
