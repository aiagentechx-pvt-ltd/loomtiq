/**
 * Disable each safety guard in turn and confirm its test fails, then restore the file.
 * Run from any directory: node platform/schema/scripts/guard-removal.mjs
 * Not part of CI. A green run of this script means a guard can be deleted unnoticed.
 *
 * The script edits source files in place. Before each edit it writes <file>.guard-backup, and a
 * crash or an interrupt restores from that file the next time the script starts.
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const vitest = join(root, 'node_modules/vitest/vitest.mjs')

function restoreLeftovers(dir) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === 'coverage') continue
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) restoreLeftovers(path)
    else if (entry.endsWith('.guard-backup')) {
      renameSync(path, path.slice(0, -'.guard-backup'.length))
      process.stdout.write(`restored ${path.slice(root.length + 1)}
`)
    }
  }
}
restoreLeftovers(join(root, 'platform/schema'))

const guards = [
  ['private palette tokens', 'platform/schema/core/src/theme/tokens.ts', 'if (css.includes(token)) return token', 'if (false) return token', 'platform/schema/core/test/profile-theme-format.test.ts', 'uses no private palette variable'],
  ['record depth compare', 'platform/schema/core/src/guards.ts', 'if (frame.depth > maxDepth) return true', 'if (false) return true', 'platform/schema/core/test/guards.test.ts', 'nested past the depth limit'],
  ['recordGuards depth call', 'platform/schema/core/src/guards.ts', 'if (nestedTooDeep(record)) {\n    return [errorOf(\'\', \'limit\', \'Record is nested too deeply\', { limit: LIMITS.maxRecordDepth })]\n  }', 'if (false) {\n    return [errorOf(\'\', \'limit\', \'Record is nested too deeply\', { limit: LIMITS.maxRecordDepth })]\n  }', 'platform/schema/core/test/guards.test.ts', 'nested past the depth limit'],
  ['checkEdits depth call', 'platform/schema/core/src/edits.ts', 'if (nestedTooDeep(input.after)) {\n    return [errorOf(\'\', \'limit\', \'Record is nested too deeply\', { limit: LIMITS.maxRecordDepth })]\n  }', 'if (false) {\n    return [errorOf(\'\', \'limit\', \'Record is nested too deeply\', { limit: LIMITS.maxRecordDepth })]\n  }', 'platform/schema/core/test/guards.test.ts', 'nested past the depth limit'],
  ['record byte limit', 'platform/schema/core/src/guards.ts', 'if (bytes > maxBytes)', 'if (false)', 'platform/schema/core/test/guards.test.ts', 'over the size limit from validateRecord'],
  ['record not serialisable', 'platform/schema/core/src/guards.ts', "return [errorOf('', 'limit', 'Record is not serialisable JSON', {})]", "throw new Error('removed')", 'platform/schema/core/test/guards.test.ts', 'not serialisable'],
  ['stringify stack overflow', 'platform/schema/core/src/guards.ts', 'if (error instanceof RangeError)', 'if (false)', 'platform/schema/core/test/review-fixes.test.ts', 'very deep record'],
  ['record unsafe keys', 'platform/schema/core/src/guards.ts', 'for (const hit of findUnsafeKeys(record))', 'for (const hit of [] as ReturnType<typeof findUnsafeKeys>)', 'platform/schema/core/test/guards.test.ts', 'recordGuards rejects an unsafe key'],
  ['array row limit', 'platform/schema/core/src/guards.ts', 'if (frame.value.length > LIMITS.maxArrayRows)', 'if (false)', 'platform/schema/core/test/guards.test.ts', 'array over 1000'],
  ['checkEdits unsafe keys', 'platform/schema/core/src/edits.ts', 'for (const hit of findUnsafeKeys(input.after))', 'for (const hit of [] as ReturnType<typeof findUnsafeKeys>)', 'platform/schema/core/test/guards.test.ts', 'checkEdits rejects an unsafe key'],
  ['submission returns guards first', 'platform/schema/core/src/submission.ts', 'if (guards.length > 0) return guards', 'if (false) return guards', 'platform/schema/core/test/guards.test.ts', 'size error before read-only'],
  ['schema byte limit', 'platform/schema/core/src/inspect.ts', 'if (bytes > LIMITS.maxSchemaBytes)', 'if (false)', 'platform/schema/core/test/guards.test.ts', 'serialised size limit'],
  ['schema not serialisable', 'platform/schema/core/src/inspect.ts', "problems.push(problem('error', 'SCHEMA', '', 'Data Schema is not serialisable JSON'))", "throw new Error('removed')", 'platform/schema/core/test/guards.test.ts', 'not serialisable'],
  ['schema unsafe keys', 'platform/schema/core/src/inspect.ts', 'for (const hit of findUnsafeKeys(schema))', 'for (const hit of [] as ReturnType<typeof findUnsafeKeys>)', 'platform/schema/core/test/guards.test.ts', 'unsafe keys in a Data Schema'],
  ['schema depth', 'platform/schema/core/src/inspect.ts', 'if (depth > LIMITS.maxDepth)', 'if (false)', 'platform/schema/core/test/guards.test.ts', '201 properties'],
  ['pattern length', 'platform/schema/core/src/inspect.ts', 'if (typeof schema.pattern === \'string\' && schema.pattern.length > LIMITS.maxPatternLength)', 'if (false)', 'platform/schema/core/test/guards.test.ts', '201 properties'],
  ['patternProperties length', 'platform/schema/core/src/inspect.ts', 'if (key.length > LIMITS.maxPatternLength)', 'if (false)', 'platform/schema/core/test/review-fixes.test.ts', 'caps format patterns'],
  ['enum length', 'platform/schema/core/src/inspect.ts', 'if (Array.isArray(schema.enum) && schema.enum.length > LIMITS.maxEnumValues)', 'if (false)', 'platform/schema/core/test/guards.test.ts', '201 properties'],
  ['properties per object', 'platform/schema/core/src/inspect.ts', 'if (available && available.size > LIMITS.maxPropertiesPerObject)', 'if (false)', 'platform/schema/core/test/guards.test.ts', '201 properties'],
  ['properties total', 'platform/schema/core/src/inspect.ts', 'if (propertyCount > LIMITS.maxPropertiesTotal)', 'if (false)', 'platform/schema/core/test/guards.test.ts', '500 only in total'],
  ['reserved $ names', 'platform/schema/core/src/inspect.ts', "if (name.startsWith('$'))", 'if (false)', 'platform/schema/core/test/guards.test.ts', 'start with \\$'],
  ['inspect $ref cycle', 'platform/schema/core/src/inspect.ts', 'if (refStack.has(ref))', 'if (false)', 'platform/schema/core/test/review-fixes.test.ts', 'schema \\$ref is recursive'],
  ['resolveSchema $ref cycle', 'platform/schema/core/src/map-errors.ts', 'if (stack.has(current.$ref))', 'if (false)', 'platform/schema/core/test/review-fixes.test.ts', 'schema \\$ref is recursive'],
  ['remote $ref', 'platform/schema/core/src/inspect.ts', "if (!ref.startsWith('#/'))", 'if (false)', 'platform/schema/core/test/profile-theme-format.test.ts', 'remote \\$ref'],
  ['placement allOf', 'platform/schema/core/src/placement.ts', 'if (Array.isArray(resolved.allOf))', 'if (false)', 'platform/schema/core/test/review-fixes.test.ts', 'through \\$ref or then'],
  ['placement then', 'platform/schema/core/src/placement.ts', 'if (isPlainObject(resolved.then)) walk(root, resolved.then, pointer, fields, byPointer, stack)', 'if (false) walk(root, resolved.then, pointer, fields, byPointer, stack)', 'platform/schema/core/test/review-fixes.test.ts', 'through \\$ref or then'],
  ['placement else', 'platform/schema/core/src/placement.ts', 'if (isPlainObject(resolved.else)) walk(root, resolved.else, pointer, fields, byPointer, stack)', 'if (false) walk(root, resolved.else, pointer, fields, byPointer, stack)', 'platform/schema/core/test/review-fixes.test.ts', 'declared only in else'],
  ['declaredNames allOf', 'platform/schema/core/src/edits.ts', 'if (Array.isArray(resolved.allOf))', 'if (false)', 'platform/schema/core/test/review-fixes.test.ts', 'through \\$ref or then'],
  ['declaredNames then', 'platform/schema/core/src/edits.ts', 'if (isPlainObject(resolved.then)) declaredNames(root, resolved.then, names, stack)', 'if (false) declaredNames(root, resolved.then, names, stack)', 'platform/schema/core/test/review-fixes.test.ts', 'through \\$ref or then'],
  ['declaredNames else', 'platform/schema/core/src/edits.ts', 'if (isPlainObject(resolved.else)) declaredNames(root, resolved.else, names, stack)', 'if (false) declaredNames(root, resolved.else, names, stack)', 'platform/schema/core/test/review-fixes.test.ts', 'declared only in else as editable'],
  ['schemaNode allOf', 'platform/schema/core/src/map-errors.ts', 'if (Array.isArray(schema.allOf)) found.push(...schema.allOf)', 'if (false) found.push(...schema.allOf)', 'platform/schema/core/test/review-fixes.test.ts', 'through \\$ref or then'],
  ['schemaNode then', 'platform/schema/core/src/map-errors.ts', 'if (isPlainObject(schema.then)) found.push(schema.then)', 'if (false) found.push(schema.then)', 'platform/schema/core/test/review-fixes.test.ts', 'through \\$ref or then'],
  ['schemaNode else', 'platform/schema/core/src/map-errors.ts', 'if (isPlainObject(schema.else)) found.push(schema.else)', 'if (false) found.push(schema.else)', 'platform/schema/core/test/review-fixes.test.ts', 'declared only in else'],
  ['uiSchema unsafe keys', 'platform/schema/core/src/consistency.ts', 'if (doc.uiSchema !== undefined) rejectUnsafeKeys(doc.uiSchema, errors)', 'if (false) rejectUnsafeKeys(doc.uiSchema, errors)', 'platform/schema/core/test/review-fixes.test.ts', 'UI Schema and in grid layout names'],
  ['gridLayout unsafe keys', 'platform/schema/core/src/consistency.ts', 'if (doc.gridLayout !== undefined) rejectUnsafeKeys(doc.gridLayout, errors)', 'if (false) rejectUnsafeKeys(doc.gridLayout, errors)', 'platform/schema/core/test/guards.test.ts', 'gridLayout itself'],
  ['gridLayouts unsafe keys', 'platform/schema/core/src/consistency.ts', 'if (doc.gridLayouts !== undefined) rejectUnsafeKeys(doc.gridLayouts, errors)', 'if (false) rejectUnsafeKeys(doc.gridLayouts, errors)', 'platform/schema/core/test/review-fixes.test.ts', 'UI Schema and in grid layout names'],
  ['format pattern length', 'platform/schema/core/src/compile.ts', 'if (pattern.source.length > LIMITS.maxPatternLength)', 'if (false)', 'platform/schema/core/test/review-fixes.test.ts', 'caps format patterns'],
  ['public validate guards', 'platform/schema/core/src/compile.ts', 'return run(record, true)', 'return run(record, false)', 'platform/schema/core/test/guards.test.ts', 'guards false'],
  ['validator cache hit', 'platform/schema/core/src/compile.ts', 'if (cached)', 'if (false && cached)', 'platform/schema/core/test/review-fixes.test.ts', 'same regExp function'],
  ['interpreter has no Ajv fallback', 'platform/schema/core/src/compile.ts', "if (options.engine === 'interpreter')", 'if (false)', 'platform/schema/core/test/interpreter.test.ts', 'does not compile with the Function constructor'],
  ['label length', 'platform/schema/core/src/consistency.ts', 'if (typeof title === \'string\' && title.length > LIMITS.maxLabelLength)', 'if (false)', 'platform/schema/core/test/guards.test.ts', 'placeholder over'],
  ['help length', 'platform/schema/core/src/consistency.ts', 'if (typeof help === \'string\' && help.length > LIMITS.maxHelpLength)', 'if (false)', 'platform/schema/core/test/guards.test.ts', 'placeholder over'],
  ['placeholder length', 'platform/schema/core/src/consistency.ts', 'if (typeof placeholder === \'string\' && placeholder.length > LIMITS.maxPlaceholderLength)', 'if (false)', 'platform/schema/core/test/guards.test.ts', 'placeholder over'],
  ['canonical -0', 'platform/schema/core/src/canonical.ts', 'if (Object.is(value, -0)) return 0', 'if (false) return 0', 'platform/schema/core/test/review-fixes.test.ts', 'SHA-256'],
  ['canonical depth', 'platform/schema/core/src/canonical.ts', "if (depth > LIMITS.maxRecordDepth) throw new TypeError('canonicalJson rejects values nested too deeply')", "if (false) throw new TypeError('canonicalJson rejects values nested too deeply')", 'platform/schema/core/test/review-fixes.test.ts', 'SHA-256'],
  ['canonical unsafe key', 'platform/schema/core/src/canonical.ts', 'if (UNSAFE.has(key)) throw new TypeError(`canonicalJson rejects unsafe key "${key}"`)', 'if (false) throw new TypeError("skip")', 'platform/schema/core/test/review-fixes.test.ts', 'SHA-256'],
  ['canonical non-finite', 'platform/schema/core/src/canonical.ts', "if (!Number.isFinite(value)) throw new TypeError('canonicalJson rejects non-finite numbers')", "if (false) throw new TypeError('canonicalJson rejects non-finite numbers')", 'platform/schema/core/test/keywords-canonical-pointers.test.ts', 'hashes canonical JSON'],
  ['canonical undefined element', 'platform/schema/core/src/canonical.ts', "if (item === undefined) throw new TypeError('canonicalJson rejects undefined array elements')", "if (false) throw new TypeError('canonicalJson rejects undefined array elements')", 'platform/schema/core/test/remaining-branches.test.ts', 'covers create-mode'],
  ['canonical undefined field', 'platform/schema/core/src/canonical.ts', "if (child === undefined) throw new TypeError('canonicalJson rejects undefined object values')", "if (false) throw new TypeError('skip')", 'platform/schema/core/test/remaining-branches.test.ts', 'covers create-mode'],
  ['format name', 'platform/schema/core/src/compile.ts', 'if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(name))', 'if (false)', 'platform/schema/core/test/remaining-branches.test.ts', 'covers create-mode'],
  ['unknown engine', 'platform/schema/core/src/compile.ts', "if (options.engine !== undefined && options.engine !== 'ajv' && options.engine !== 'interpreter')", 'if (false)', 'platform/schema/core/test/remaining-branches.test.ts', 'covers create-mode'],
  ['deepEqual -0', 'platform/schema/core/src/equal.ts', 'if (typeof left === \'number\' && typeof right === \'number\' && left === 0 && right === 0) return true', 'if (false) return true', 'platform/schema/core/test/review-fixes.test.ts', 'SHA-256'],
  ['schema document depth', 'platform/schema/core/src/inspect.ts', 'if (nestedTooDeep(schema))', 'if (false)', 'platform/schema/core/test/review-fixes.test.ts', 'schema default nested'],
  ['canonical compile error', 'platform/schema/core/src/compile.ts', "const message = error instanceof Error ? error.message : 'Schema could not be canonicalised'\n    throw new SchemaCompileError([problem('error', 'SCHEMA', '', message)])", 'throw error', 'platform/schema/core/test/review-fixes.test.ts', 'canonical schema error'],
  ['submission regExp', 'platform/schema/core/src/submission.ts', 'regExp: input.regExp,', '', 'platform/schema/core/test/review-fixes.test.ts', 'passes regExp through'],
  ['root $ref', 'platform/schema/core/src/inspect.ts', "if (ref === '#')", 'if (false)', 'platform/schema/core/test/review-fixes.test.ts', 'broken local'],
  ['broken $ref', 'platform/schema/core/src/inspect.ts', 'if (!target.found || !isPlainObject(target.value))', 'if (false)', 'platform/schema/core/test/review-fixes.test.ts', 'broken local'],
  ['undeclared create message', 'platform/schema/core/src/edits.ts', 'errors.push(errorOf(child, \'notEditable\', "This field can\'t be submitted", {}))', 'void child', 'platform/schema/core/test/review-fixes.test.ts', 'additionalProperties is not false'],
  ['undeclared edit change', 'platform/schema/core/src/edits.ts', 'errors.push(errorOf(child, \'notEditable\', "This field can\'t be changed", {}))', 'void child', 'platform/schema/core/test/review-fixes.test.ts', 'changed on an existing'],
  ['decimal string type', 'platform/schema/core/src/decimal.ts', 'if (!isStringType(node.type)) {', 'if (false) {', 'platform/schema/core/test/decimal.test.ts', 'rejects money declared as a number'],
  ['decimal canonical pattern', 'platform/schema/core/src/decimal.ts', 'if (node.pattern !== expected) {', 'if (false) {', 'platform/schema/core/test/decimal.test.ts', 'rejects a pattern that is not the canonical one'],
  ['decimal numeric bounds', 'platform/schema/core/src/decimal.ts', 'if (Object.hasOwn(node, keyword)) {', 'if (false) {', 'platform/schema/core/test/decimal.test.ts', 'rejects keywords that do nothing on a string'],
  ['money scale matches currency', 'platform/schema/core/src/decimal.ts', "} else if (kind === 'money' && currencyDecimals(spec.currency) !== spec.scale) {", '} else if (false) {', 'platform/schema/core/test/decimal.test.ts', 'checks the scale and the currency table'],
  ['missing currencyPointer', 'platform/schema/core/src/consistency.ts', 'if (parsed.value.currencyPointer && !schemaNode(root, parsed.value.currencyPointer))', 'if (false)', 'platform/schema/core/test/review-fixes.test.ts', 'extra document pointers'],
  ['missing rowKey', 'platform/schema/core/src/consistency.ts', 'if (parsed.data.rowKey && !schemaNode(dataSchema, parsed.data.rowKey))', 'if (false)', 'platform/schema/core/test/review-fixes.test.ts', 'extra document pointers'],
  ['validator LRU eviction', 'platform/schema/core/src/compile.ts', 'while (cache.size > LIMITS.validatorCacheSize)', 'while (false && cache.size > LIMITS.validatorCacheSize)', 'platform/schema/core/test/review-fixes.test.ts', 'evicts the oldest'],
  ['designer unsafe field name', 'platform/schema/designer/src/names.ts', 'if (UNSAFE.has(name)) return `Property name "${name}" is not allowed`', 'if (false) return "skip"', 'platform/schema/designer/test/names.test.ts', 'rejects an unsafe field name'],
  ['link scheme', 'platform/schema/grid/src/link.ts', "if (url.protocol !== 'http:' && url.protocol !== 'https:') return null", 'if (false) return null', 'platform/schema/grid/test/grid-core.test.tsx', 'link scheme rejects javascript'],
  ['host plain text type', 'platform/schema/grid/src/host-text.tsx', "if (typeof value !== 'string') return ''", 'if (false) return \'\'', 'platform/schema/grid/test/row-features.test.tsx', 'host action text is plain text'],
  ['host plain text render', 'platform/schema/grid/src/host-text.tsx', 'const text = hostPlainText(value)', 'const text = \'\'', 'platform/schema/grid/test/row-features.test.tsx', 'host action text is plain text'],
  ['bulk danger confirm', 'platform/schema/grid/src/confirm-guard.ts', "if (action.tone === 'danger') return true", 'if (false) return true', 'platform/schema/grid/test/row-features.test.tsx', 'a non-destructive bulk action runs without a confirm and a danger action still confirms'],
  ['bulk immediate confirm', 'platform/schema/grid/src/confirm-guard.ts', "if (action.confirm === false) return false", 'if (false) return false', 'platform/schema/grid/test/row-features.test.tsx', 'a non-destructive bulk action runs without a confirm and a danger action still confirms'],
  ['bulk retry confirm', 'platform/schema/grid/src/grid.tsx', 'if (bulkNeedsConfirm(action))', 'if (false)', 'platform/schema/grid/test/row-features.test.tsx', 'a danger retry confirms before it runs'],
  ['bulk confirm enter', 'platform/schema/grid/src/confirm-guard.ts', 'if (input.elapsedMs < CONFIRM_ARM_MS) return false', 'if (false) return false', 'platform/schema/grid/test/grid-core.test.tsx', 'bulk Enter on open does not confirm'],
  ['bulk confirm focus', 'platform/schema/grid/src/confirm-guard.ts', 'button?.focus()', 'void button', 'platform/schema/grid/test/grid-core.test.tsx', 'bulk Enter on open does not confirm'],
  ['armed action timeout', 'platform/schema/grid/src/use-armed-action.ts', 'const timer = window.setTimeout(() => setArmedAt(null), timeoutMs)', 'const timer = window.setTimeout(() => undefined, timeoutMs)', 'platform/schema/grid/test/grid-core.test.tsx', 'armed hint clears after 5 s'],
  ['armed action blur', 'platform/schema/grid/src/use-armed-action.ts', 'disarm()', 'void disarm', 'platform/schema/grid/test/grid-core.test.tsx', 'armed hint clears on blur'],
  ['row virtualisation', 'platform/schema/grid/src/virtualize.ts', 'if (rowCount > 100) return true', 'if (false) return true', 'platform/schema/grid/test/grid-core.test.tsx', 'virtualises rows above 100'],
  ['lookup batch size', 'platform/schema/grid/src/lookup-batch.ts', 'return keys.slice(0, 200)', 'return keys.slice(0, keys.length)', 'platform/schema/grid/test/grid-core.test.tsx', 'lookup batches at most 200 keys'],
  ['link length', 'platform/schema/grid/src/link.ts', 'if (typeof value !== \'string\' || value.length === 0 || value.length > 2048) return null', 'if (false) return null', 'platform/schema/grid/test/review.test.tsx', 'link length rejects 2048'],
  ['link control characters', 'platform/schema/grid/src/link.ts', 'if (code <= 32 || code === 127) return null', 'if (false) return null', 'platform/schema/grid/test/review.test.tsx', 'link control characters are not links'],
  ['link credentials', 'platform/schema/grid/src/link.ts', 'if (url.username.length > 0 || url.password.length > 0) return null', 'if (false) return null', 'platform/schema/grid/test/review.test.tsx', 'link rejects credentials'],
  ['link parsed href', 'platform/schema/grid/src/link.ts', 'return url.href', 'return value', 'platform/schema/grid/test/review.test.tsx', 'link href is the parsed url'],
  ['schema unsafe segment', 'platform/schema/grid/src/columns.ts', 'UNSAFE.has(segment) || ', '', 'platform/schema/grid/test/review.test.tsx', 'schema walk rejects unsafe keys'],
  ['count unsafe key', 'platform/schema/grid/src/count.ts', 'if (UNSAFE.has(head)) return 0', 'if (false) return 0', 'platform/schema/grid/test/review.test.tsx', 'count rejects unsafe keys'],
  ['virtual resolver', 'platform/schema/grid/src/format.ts', 'if (!resolveVirtual) return UNRESOLVED_VIRTUAL', 'if (false) return UNRESOLVED_VIRTUAL', 'platform/schema/grid/test/review.test.tsx', 'virtual column without a resolver is an error'],
  ['empty tag chips', 'platform/schema/grid/src/format.ts', 'if (chips.length === 0) return { kind: \'empty\' }', 'if (false) return { kind: \'empty\' }', 'platform/schema/grid/test/review.test.tsx', 'empty tag values render an empty cell'],
  ['tag chip cap', 'platform/schema/grid/src/format.ts', 'chips.slice(0, 3)', 'chips', 'platform/schema/grid/test/review.test.tsx', 'tag chips stop at 3'],
  ['confidence range', 'platform/schema/grid/src/format.ts', 'if (typeof value !== \'number\' || !Number.isFinite(value) || value < 0 || value > 1)', 'if (false)', 'platform/schema/grid/test/review.test.tsx', 'confidence outside 0 to 1 warns'],
  ['missing currency', 'platform/schema/grid/src/format.ts', 'if (!model.currency) return { status: \'invalid\', message: \'Missing currency code\' }', 'if (false) return { status: \'invalid\', message: \'Missing currency code\' }', 'platform/schema/grid/test/review.test.tsx', 'missing currency code is an error'],
  ['lookup failure state', 'platform/schema/grid/src/format.ts', 'if (label === LOOKUP_FAILED) return { kind: \'lookup\', text: key, state: \'error\' }', 'if (false) return { kind: \'lookup\', text: key, state: \'error\' }', 'platform/schema/grid/test/review.test.tsx', 'shows a lookup error instead of not found'],
  ['keyboard modifiers', 'platform/schema/grid/src/keyboard.ts', 'if (modifiers?.altKey || modifiers?.ctrlKey || modifiers?.metaKey) return { type: \'ignore\' }', 'if (false) return { type: \'ignore\' }', 'platform/schema/grid/test/review.test.tsx', 'modifier keys do not move the grid'],
  ['keyboard escape', 'platform/schema/grid/src/keyboard.ts', 'if (key === \'Escape\') return { type: \'clear\' }', 'if (false) return { type: \'clear\' }', 'platform/schema/grid/test/review.test.tsx', 'Escape clears search and selection'],
  ['dialog escape', 'platform/schema/grid/src/dialog.tsx', 'if (event.key === \'Escape\') {\n            event.preventDefault()\n            event.stopPropagation()\n            onCancel()', 'if (false) {\n            event.preventDefault()\n            event.stopPropagation()\n            onCancel()', 'platform/schema/grid/test/review.test.tsx', 'Escape closes the bulk dialog'],
  ['help escape', 'platform/schema/grid/src/dialog.tsx', 'if (event.key === \'Escape\') {\n            event.preventDefault()\n            event.stopPropagation()\n            onClose()', 'if (false) {\n            event.preventDefault()\n            event.stopPropagation()\n            onClose()', 'platform/schema/grid/test/review.test.tsx', 'Escape closes keyboard help'],
  ['cancel enter', 'platform/schema/grid/src/dialog.tsx', 'if (event.target === cancelRef.current) {\n            onCancel()\n            return\n          }', 'if (false) {\n            onCancel()\n            return\n          }', 'platform/schema/grid/test/review.test.tsx', 'Enter on Cancel cancels the bulk dialog'],
  ['query length', 'platform/schema/grid/src/query.ts', 'globalFilter.slice(0, 200)', 'globalFilter', 'platform/schema/grid/test/review.test.tsx', 'query search is capped at 200 characters'],
  ['query sort cap', 'platform/schema/grid/src/query.ts', 'sorting.slice(0, 3)', 'sorting', 'platform/schema/grid/test/review.test.tsx', 'query sort is capped at 3'],
  ['query filter cap', 'platform/schema/grid/src/query.ts', 'columnFilters.slice(0, 20)', 'columnFilters', 'platform/schema/grid/test/review.test.tsx', 'query filters are capped at 20'],
  ['search visible columns', 'platform/schema/grid/src/query.ts', 'if (visible ? !visible.has(column.id) : column.hidden) continue', 'if (false) continue', 'platform/schema/grid/test/review.test.tsx', 'search ignores hidden columns'],
  ['armed repeat', 'platform/schema/grid/src/use-armed-action.ts', 'if (event.repeat) return', 'if (false) return', 'platform/schema/grid/test/review.test.tsx', 'repeated Enter does not confirm an armed action'],
  ['armed interval', 'platform/schema/grid/src/use-armed-action.ts', 'if (Date.now() - armedAt < CONFIRM_ARM_MS) return', 'if (false) return', 'platform/schema/grid/test/review.test.tsx', 'armed action waits 400 ms'],
  ['row key required', 'platform/schema/grid/src/row-key.ts', 'if (!rowKey) return [\'A rowKey is required\']', 'if (false) return [\'A rowKey is required\']', 'platform/schema/grid/test/review.test.tsx', 'a grid requires a rowKey'],
  ['row key value', 'platform/schema/grid/src/row-key.ts', 'if (id === null) {\n      messages.push(`Row ${index + 1} has no value for rowKey ${rowKey}`)', 'if (false) {\n      messages.push(`Row ${index + 1} has no value for rowKey ${rowKey}`)', 'platform/schema/grid/test/review.test.tsx', 'rejects a missing, empty, or duplicate row key'],
  ['duplicate row key', 'platform/schema/grid/src/row-key.ts', 'if (seen.has(id)) messages.push(`Duplicate row key "${id}"`)', 'if (false) messages.push(`Duplicate row key "${id}"`)', 'platform/schema/grid/test/review.test.tsx', 'rejects a missing, empty, or duplicate row key'],
  ['lookup miss', 'platform/schema/grid/src/format.ts', 'if (label === null || label === \'\') return { kind: \'lookup\', text: key, state: \'missing\' }', 'if (false) return { kind: \'lookup\', text: key, state: \'missing\' }', 'platform/schema/grid/test/review.test.tsx', 'shows not found only for a real miss'],
  ['lookup retry', 'platform/schema/grid/src/lookup.ts', 'if (attempt < 2)', 'if (false)', 'platform/schema/grid/test/review.test.tsx', 'does not keep a failed lookup forever'],
  ['selection null prototype', 'platform/schema/grid/src/selection.ts', 'Object.create(null)', '{}', 'platform/schema/grid/test/review.test.tsx', 'selection keeps a __proto__ row id'],
  ['apply geometry', 'platform/schema/grid/src/paint.tsx', 'if (ref.current) applyGeometry(ref.current, boxRef.current)', 'if (false) applyGeometry(ref.current, boxRef.current)', 'platform/schema/grid/test/review.test.tsx', 'geometry re-applies when the signature changes'],
  ['geometry signature', 'platform/schema/grid/src/paint.tsx', '}, [signature])', '}, [])', 'platform/schema/grid/test/review.test.tsx', 'geometry re-applies when the signature changes'],
  ['cache currencyPointer', 'platform/schema/grid/src/format.ts', 'model.currencyPointer ?? \'\'', '\"\"', 'platform/schema/grid/test/review.test.tsx', 'view cache includes currencyPointer'],
  ['cache decimals', 'platform/schema/grid/src/format.ts', 'model.decimals ?? \'\'', '\"\"', 'platform/schema/grid/test/review.test.tsx', 'view cache includes decimals'],
  ['cache tagFallback', 'platform/schema/grid/src/format.ts', 'model.tagFallback,', '', 'platform/schema/grid/test/review.test.tsx', 'view cache includes tagFallback'],
  ['cache threshold mid', 'platform/schema/grid/src/format.ts', 'model.thresholds.mid,', '', 'platform/schema/grid/test/review.test.tsx', 'view cache includes thresholds.mid'],
  ['cache toneFor', 'platform/schema/grid/src/format.ts', 'fnStamp(options.toneFor),', '', 'platform/schema/grid/test/review.test.tsx', 'view cache includes toneFor'],
  ['cache resolveVirtual', 'platform/schema/grid/src/format.ts', 'fnStamp(options.resolveVirtual),', '', 'platform/schema/grid/test/review.test.tsx', 'view cache includes resolveVirtual'],
  ['cache pointer', 'platform/schema/grid/src/format.ts', '    model.pointer,', '', 'platform/schema/grid/test/review.test.tsx', 'view cache includes pointer'],
  ['sort cache resolveVirtual', 'platform/schema/grid/src/format.ts', 'fnStamp(resolveVirtual)', '\"\"', 'platform/schema/grid/test/review.test.tsx', 'sort cache includes resolveVirtual'],
  ['grid decimal cell check', 'platform/schema/grid/src/format.ts', "return typeof value === 'string' && isDecimalText(value, decimal.scale, decimal.signed) ? value : undefined", 'return value as string', 'platform/schema/grid/test/review.test.tsx', 'money that is a JSON number is an error'],
  ['currency pointer missing', 'platform/schema/grid/src/format.ts', 'if (!hit.found || hit.value == null || hit.value === \'\') return { status: \'invalid\', message: \'Missing currency code\' }', 'if (false) return { status: \'invalid\', message: \'Missing currency code\' }', 'platform/schema/grid/test/review.test.tsx', 'currency pointer value missing is an error'],
  ['model currency code', 'platform/schema/grid/src/format.ts', 'if (!/^[A-Z]{3}$/.test(model.currency)) return { status: \'invalid\', message: \'Invalid currency code\' }', 'if (false) return { status: \'invalid\', message: \'Invalid currency code\' }', 'platform/schema/grid/test/review.test.tsx', 'model currency must be a 3 letter code'],
  ['help focus return', 'platform/schema/grid/src/dialog.tsx', 'closeRef.current?.focus()\n    return () => {\n      returnTo.current?.focus()\n    }', 'closeRef.current?.focus()\n    return () => {\n      void returnTo\n    }', 'platform/schema/grid/test/review.test.tsx', 'help dialog returns focus to the trigger'],
  ['row key message cap', 'platform/schema/grid/src/row-key.ts', 'if (messages.length <= SHOWN) return messages', 'if (true) return messages', 'platform/schema/grid/test/review.test.tsx', 'row key errors stop after 8 messages'],
  ['row key type', 'platform/schema/grid/src/row-key.ts', '  return null\n}', '  return String(value)\n}', 'platform/schema/grid/test/review.test.tsx', 'rejects an object row key'],
  ['lookup in flight', 'platform/schema/grid/src/lookup.ts', 'if (inflight.current.has(cacheKey)) return undefined', 'if (false) return undefined', 'platform/schema/grid/test/review.test.tsx', 'lookup in flight is requested once'],
  ['count own value', 'platform/schema/grid/src/count.ts', 'if (!descriptor || !Object.hasOwn(descriptor, \'value\')) return 0', 'if (false) return 0', 'platform/schema/grid/test/review.test.tsx', 'count rejects inherited properties'],
  ['blank tag text', 'platform/schema/grid/src/format.ts', 'item.trim() === \'\'', 'false', 'platform/schema/grid/test/review.test.tsx', 'whitespace tag values render an empty cell'],
  ['unconfigured lookup view', 'platform/schema/grid/src/format.ts', 'if (!lookupText || !model.lookup?.labelColumn) return { kind: \'lookup\', text: \'Lookup not configured\', state: \'unconfigured\' }', 'if (false) return { kind: \'lookup\', text: \'Lookup not configured\', state: \'unconfigured\' }', 'platform/schema/grid/test/review.test.tsx', 'lookup without a label column is not configured'],
  ['lookup label required', 'platform/schema/grid/src/lookup.ts', 'if (!model?.lookup?.labelColumn) return LOOKUP_UNCONFIGURED', 'if (false) return LOOKUP_UNCONFIGURED', 'platform/schema/grid/test/review.test.tsx', 'lookup without a label column is not configured'],
  ['lookup source missing', 'platform/schema/grid/src/lookup.ts', 'if (!sourcesNow || sourcesNow.length === 0) return LOOKUP_UNCONFIGURED', 'if (false) return LOOKUP_UNCONFIGURED', 'platform/schema/grid/test/review.test.tsx', 'configured lookup with no data source is not configured'],
  ['lookup source unmatched', 'platform/schema/grid/src/lookup.ts', 'if (!source) return LOOKUP_UNCONFIGURED', 'if (false) return LOOKUP_UNCONFIGURED', 'platform/schema/grid/test/review.test.tsx', 'configured lookup with an unmatched source is not configured'],
  ['card text title', 'platform/schema/grid/src/grid.tsx', 'model.kind === \'field\' && model.display === \'text\'', 'false', 'platform/schema/grid/test/review.test.tsx', 'uses the first text column when nothing is pinned'],
  ['pinned card title', 'platform/schema/grid/src/grid.tsx', 'const title = pinned ?? text', 'const title = text ?? pinned', 'platform/schema/grid/test/review.test.tsx', 'pinned column wins the card title'],
  ['row key finite', 'platform/schema/grid/src/row-key.ts', 'typeof value === \'number\' && Number.isFinite(value)', 'typeof value === \'number\'', 'platform/schema/grid/test/review.test.tsx', 'rejects a NaN row key'],
  ['form size before walk', 'platform/schema/form/src/assess.ts', 'if (measured.bytes > maxBytes) return { errors: [limitError(\'Record is too large\', maxBytes)] }', 'if (false) return { errors: [limitError(\'Record is too large\', maxBytes)] }', 'platform/schema/form/test/hostile.test.tsx', 'size is checked before the deep walk'],
  ['form layout data schema', 'platform/schema/form/src/layout-key.ts', 'stamp(input.dataSchema)', '\'\'', 'platform/schema/form/test/hostile.test.tsx', 'layout key includes the data schema'],
  ['form layout ui schema', 'platform/schema/form/src/layout-key.ts', 'stamp(input.uiSchema)', '\'\'', 'platform/schema/form/test/hostile.test.tsx', 'layout key includes the ui schema'],
  ['form layout mode', 'platform/schema/form/src/layout-key.ts', 'input.mode', '\'\'', 'platform/schema/form/test/hostile.test.tsx', 'layout key includes the mode'],
  ['form layout widgets', 'platform/schema/form/src/layout-key.ts', 'input.widgetNames', '\'\'', 'platform/schema/form/test/hostile.test.tsx', 'layout key includes widget names'],
  ['form layout displays', 'platform/schema/form/src/layout-key.ts', 'input.displayNames', '\'\'', 'platform/schema/form/test/hostile.test.tsx', 'layout key includes display names'],
  ['form locale default', 'platform/schema/form/src/format.ts', "return locale || 'en'", 'return locale as string', 'platform/schema/form/test/edges.test.ts', 'defaults the locale'],
  ['form submit regExp', 'platform/schema/form/src/browser-errors.ts', 'regExp: input.regExp,\n      resolver: input.resolver,', 'resolver: input.resolver,', 'platform/schema/form/test/hostile.test.tsx', 'submit validation uses the host regExp engine'],
  ['form edit regExp', 'platform/schema/form/src/browser-errors.ts', 'regExp: input.regExp,\n    })\n    return validateRecord', '})\n    return validateRecord', 'platform/schema/form/test/hostile.test.tsx', 'edit validation uses the host regExp engine'],
  ['form edit readOnly', 'platform/schema/form/src/browser-errors.ts', 'if (edits.length > 0) return edits', 'if (false) return edits', 'platform/schema/form/test/hostile.test.tsx', 'rejects a tampered read-only value'],
  ['form unsafe key', 'platform/schema/form/src/unsafe.ts', 'if (UNSAFE.has(key) || isUnsafeKey(key))', 'if (false)', 'platform/schema/form/test/branches.test.tsx', 'names an unsafe key inside an array'],
  ['form top-level unsafe key', 'platform/schema/form/src/form.tsx', 'blockingUnsafe([submitted, current.value, current.draft, current.defaultValue, current.initialValues])', 'blockingUnsafe([submitted])', 'platform/schema/form/test/hostile.test.tsx', 'blocks submit for a top-level unsafe key'],
  ['form link href', 'platform/schema/form/src/display.tsx', 'safeHttpUrl(value)', 'value', 'platform/schema/form/test/hostile.test.tsx', 'renders only absolute http and https links'],
  ['form line virtual', 'platform/schema/form/src/lines.tsx', 'const virtual = count > 100', 'const virtual = false', 'platform/schema/form/test/widgets.test.tsx', 'virtualises line items above 100 rows'],
  ['form autosave minimum', 'platform/schema/form/src/form.tsx', '|| props.autosaveMs < 5000) return undefined', '|| false) return undefined', 'platform/schema/form/test/widgets.test.tsx', 'refuses a short autosave interval'],
  ['form autosave message', 'platform/schema/form/src/form.tsx', 'const autosaveIssue = props.autosaveMs !== undefined && props.autosaveMs < 5000', 'const autosaveIssue = false', 'platform/schema/form/test/widgets.test.tsx', 'refuses a short autosave interval'],
  ['form double submit', 'platform/schema/form/src/form.tsx', 'if (lock.current) return', 'if (false) return', 'platform/schema/form/test/form-submit.test.tsx', 'submits once when the button is clicked twice'],
  ['form beforeSubmit', 'platform/schema/form/src/form.tsx', 'if (gate === false) return', 'if (false) return', 'platform/schema/form/test/anti-abuse.test.tsx', 'blocks the submit message'],
  ['form honeypot tab', 'platform/schema/form/src/form.tsx', 'tabIndex={-1}', 'tabIndex={0}', 'platform/schema/form/test/anti-abuse.test.tsx', 'honeypot is not a tab stop'],
  ['form honeypot hidden', 'platform/schema/form/src/form.tsx', 'className="lmtq-form-honeypot" aria-hidden="true"', 'className="lmtq-form-honeypot" aria-hidden="false"', 'platform/schema/form/test/anti-abuse.test.tsx', 'honeypot is not a tab stop'],
  ['bridge origin exact', 'platform/schema/core/src/bridge.ts', 'if (entry === origin) return true', 'if (origin.startsWith(entry)) return true', 'platform/schema/designer/test/embed.test.ts', 'ignores a non-allow-listed origin'],
  ['bridge source', 'platform/schema/core/src/bridge.ts', 'if (event.source == null || event.source !== options.source) return { ok: false, reason: \'source\' }', 'if (false) return { ok: false, reason: \'source\' }', 'platform/schema/designer/test/embed.test.ts', 'wrong window'],
  ['bridge target origin', 'platform/schema/core/src/bridge.ts', 'if (!isExactOrigin(origin)) {\n    throw new TypeError(\'targetOrigin must be an exact http(s) origin\')', 'if (false) {\n    throw new TypeError(\'targetOrigin must be an exact http(s) origin\')', 'platform/schema/designer/test/embed.test.ts', 'wildcard targetOrigin'],
  ['form generic failure', 'platform/schema/form/src/form.tsx', 'else setFailure(RETRY)', 'else setFailure(error instanceof Error ? error.message : RETRY)', 'platform/schema/form/test/widgets.test.tsx', 'shows a generic retry message'],
  ['form optional readOnly omit', 'platform/schema/form/src/defaults.ts', 'if (field.schema.readOnly !== true || field.required) continue', 'if (false) continue', 'platform/schema/form/test/widgets.test.tsx', 'evaluates visibility and default records'],
  ['form span clamp', 'platform/schema/form/src/model.ts', 'if (value > columns) return columns', 'if (false) return columns', 'platform/schema/form/test/widgets.test.tsx', 'clamps a field span to the section columns'],
  ['form visibility invalid', 'platform/schema/form/src/values.ts', 'if (invalid) return true', 'if (false) return true', 'platform/schema/form/test/widgets.test.tsx', 'evaluates visibility and default records'],
  ['array item readOnly', 'platform/schema/core/src/placement.ts', 'if (itemNode.readOnly === true)', 'if (false)', 'platform/schema/core/test/array-item-readonly.test.ts', 'rejects a changed read-only primitive array item'],
  ['query sort allow-list', 'platform/schema/core/src/grid-query.ts', 'if (column.sortable !== true)', 'if (false)', 'platform/schema/core/test/grid-query.test.ts', 'columns the layout does not allow'],
  ['query filter allow-list', 'platform/schema/core/src/grid-query.ts', 'if (column.filterable !== true)', 'if (false)', 'platform/schema/core/test/grid-query.test.ts', 'columns the layout does not allow'],
  ['query size before walk', 'platform/schema/core/src/grid-query.ts', 'if (measured.bytes > maxBytes) return [errorOf(\'\', \'limit\', `${label} is too large`, { limit: maxBytes })]', 'if (false) return [errorOf(\'\', \'limit\', `${label} is too large`, { limit: maxBytes })]', 'platform/schema/core/test/grid-query.test.ts', 'decides query size before the walk'],
  ['query unsafe key', 'platform/schema/core/src/grid-query.ts', 'for (const hit of findUnsafeKeys(value))', 'for (const hit of [] as ReturnType<typeof findUnsafeKeys>)', 'platform/schema/core/test/grid-query.test.ts', 'names an unsafe key'],
  ['sheet size before walk', 'platform/schema/form/src/sheet.ts', 'if (bytes > maxBytes) return reject(\'limit\', \'Sheet is too large\', \'\')', 'if (false) return reject(\'limit\', \'Sheet is too large\', \'\')', 'platform/schema/form/test/sheet.test.ts', 'decides sheet size before the walk'],
  ['sheet apply nothing', 'platform/schema/form/src/sheet.ts', 'if (server.length > 0) {', 'if (false) {', 'platform/schema/form/test/sheet.test.ts', 'unknown column applies nothing'],
  ['sheet unknown key', 'platform/schema/form/src/sheet.ts', 'entries.push([extra.name, text])', 'void extra', 'platform/schema/form/test/sheet.test.ts', 'unknown column applies nothing'],
  ['sheet formula text', 'platform/schema/form/src/sheet.ts', 'if (formulaText(text)) return text', 'if (formulaText(text)) return 0', 'platform/schema/form/test/sheet.test.ts', 'keeps formula text'],
  ['server host count', 'platform/schema/grid/src/host-count.ts', 'const hostTotal = total', 'const hostTotal = -1', 'platform/schema/grid/test/server-mode.test.tsx', 'counts come from the host'],
  ['line commit keeps edits', 'platform/schema/form/src/lines.tsx', 'reportLineFailure(rowId, outcome)', 'revertRow(rowId, index)', 'platform/schema/form/test/line-commit.test.tsx', 'failed save keeps that row\'s edits'],
  ['line reply after reload', 'platform/schema/form/src/lines.tsx', 'function reloadSuperseded(startedAt: number): boolean {\n    return startedAt !== reloadRef.current\n  }', 'function reloadSuperseded(startedAt: number): boolean {\n    return false\n  }', 'platform/schema/form/test/line-commit.test.tsx', 'stale line reply does not overwrite the reordered row'],
  ['line write uses live rows', 'platform/schema/form/src/lines.tsx', 'function liveLineRows(): unknown[] {\n    return readRows(readPath(readRecord(), field.pointer))\n  }', 'function liveLineRows(): unknown[] {\n    return rowsRef.current\n  }', 'platform/schema/form/test/line-commit.test.tsx', 'two line saves resolved in the same tick both stick'],
  ['annotation plain text', 'platform/schema/form/src/line-notes.tsx', 'export function plainAnnotation(value: string): string {\n  return value\n}', 'export function plainAnnotation(value: string): string {\n  return value.replace(/<[^>]*>/g, \'\')\n}', 'platform/schema/form/test/line-commit.test.tsx', 'annotation text and source stay plain text'],
]

function reportedTestFailure(output, status) {
  if (/Test Files\s+\d+\s+failed/.test(output) || /\bFAIL\s+\S/.test(output)) return true
  return status === 124 && /RUN\s+v/.test(output)
}

const results = []
// An optional argument limits the sweep to guards whose name contains it, for example "decimal".
const only = process.argv[2]
for (const [name, file, from, to, test, title] of guards) {
  if (only && !name.includes(only)) continue
  const path = join(root, file)
  const original = readFileSync(path, 'utf8')
  const count = original.split(from).length - 1
  if (count !== 1) {
    process.stderr.write(`guard sweep aborted on ${name}: snippet count ${count} in ${file}\n`)
    process.exit(1)
  }
  writeFileSync(`${path}.guard-backup`, original)
  const restore = () => {
    writeFileSync(path, original)
    rmSync(`${path}.guard-backup`, { force: true })
  }
  const onSignal = () => {
    restore()
    process.exit(130)
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  writeFileSync(path, original.replace(from, () => to))
  let failed = false
  let detail = 'tests stayed green'
  let abort = ''
  try {
    const packageRoot = join(root, test.split('/test/')[0] ?? '')
    execFileSync(process.execPath, [vitest, 'run', '--coverage.enabled=false', test.slice(packageRoot.length - root.length), '-t', title], {
      cwd: packageRoot,
      encoding: 'utf8',
      timeout: 120_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (error) {
    const output = `${error.stdout ?? ''}\n${error.stderr ?? ''}`
    if (reportedTestFailure(output, error.status)) {
      failed = true
      detail = error.status === 124 ? 'timed out' : `exit ${error.status}`
    } else {
      abort = `${output}\nguard sweep aborted on ${name}: vitest did not report a test failure (exit ${error.status ?? 'unknown'})\n`
    }
  } finally {
    restore()
    process.removeListener('SIGINT', onSignal)
    process.removeListener('SIGTERM', onSignal)
  }
  if (abort) {
    process.stderr.write(abort)
    process.exit(1)
  }
  results.push({ name, file, test: `${test} > ${title}`, failed, detail })
  process.stdout.write(`${failed ? 'FAIL' : 'GREEN'}  ${name}  (${detail})\n`)
}

const green = results.filter((item) => !item.failed)
process.stdout.write(`\n${results.length - green.length}/${results.length} guards failed a test\n`)
if (green.length) {
  process.stderr.write(`STILL GREEN:\n${green.map((item) => `${item.name}: ${item.detail}`).join('\n')}\n`)
  process.exitCode = 1
}
