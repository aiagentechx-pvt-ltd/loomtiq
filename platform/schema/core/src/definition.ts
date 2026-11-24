import { checkConsistency } from './consistency.js'
import { inspectSchema } from './inspect.js'
import { isPlainObject } from './json.js'
import { problem } from './problem.js'
import { registeredFormatNames } from './compile.js'
import type { ConsistencyOptions, DefinitionResult, Tier, TierFinding } from './types.js'

export function validateDefinition(doc: unknown, options: ConsistencyOptions = {}): DefinitionResult {
  if (!isPlainObject(doc) || !Object.hasOwn(doc, 'dataSchema')) {
    return {
      errors: [problem('error', 'SCHEMA', '', 'A definition needs a Data Schema')],
      warnings: [],
      tier: 'C',
      tierFindings: [],
    }
  }
  const formats = [...registeredFormatNames(), ...(options.formats ?? [])]
  const inspection = inspectSchema(doc.dataSchema, { formats })
  const consistency = checkConsistency(doc, options)
  const findings = [...inspection.findings, ...consistency.findings]
  const errors = [
    ...inspection.problems,
    ...inspection.findings
      .filter((finding) => finding.tier === 'C')
      .map((finding) => problem('error', 'UNSUPPORTED_KEYWORD', finding.pointer, finding.message)),
    ...consistency.errors,
  ]
  return {
    errors,
    warnings: [...inspection.warnings, ...consistency.warnings],
    tier: worse(inspection.tier, consistency.tier),
    tierFindings: findings,
  }
}

function worse(left: Tier, right: Tier): Tier {
  if (left === 'C' || right === 'C') return 'C'
  if (left === 'B' || right === 'B') return 'B'
  return 'A'
}

export type { TierFinding }
