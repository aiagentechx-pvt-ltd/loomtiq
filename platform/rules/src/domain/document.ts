import { RulesInputError } from './errors';

/**
 * Decision tables only. A decision node loads another graph by key and a
 * function node runs JavaScript; neither is allowed. An expression node is the
 * unary helper a table sometimes needs.
 */
const ALLOWED_NODE_TYPES = new Set([
  'inputNode',
  'outputNode',
  'decisionTableNode',
  'expressionNode',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reject a document that is not a decision table. This check is plain JavaScript and runs in the
 * caller's process; compiling the document and parsing its cells runs in the sandbox
 * (`checkDecisionDocument`).
 */
export function assertDecisionDocument(content: unknown): void {
  if (!isRecord(content) || !Array.isArray(content.nodes)) {
    throw new RulesInputError('A decision document needs a nodes array.');
  }
  for (const node of content.nodes) {
    if (!isRecord(node) || typeof node.type !== 'string') {
      throw new RulesInputError('Each decision node needs a type.');
    }
    if (!ALLOWED_NODE_TYPES.has(node.type)) {
      throw new RulesInputError(
        `Decision node type "${node.type}" is not allowed. Only input, output, decision table, and expression nodes are.`,
      );
    }
  }
}

/** A date as `YYYY-MM-DD` that exists on the calendar. */
export function assertIsoDate(value: unknown, label: string): asserts value is string {
  const valid =
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
  if (!valid) {
    throw new RulesInputError(`${label} must be a calendar date as YYYY-MM-DD.`);
  }
}
