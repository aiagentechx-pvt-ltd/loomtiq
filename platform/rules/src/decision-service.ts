import { and, desc, eq, lte } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { assertDecisionDocument, assertIsoDate } from './domain/document';
import { DecisionNotFoundError, RulesEvaluationError } from './domain/errors';
import { assertDecimalsUnchanged, prepareDecisionInput } from './domain/input';
import type { RulesSandbox } from './sandbox/pool';
import { getRulesSandbox } from './sandbox/shared';
import { withTenantSession } from './session.sql-escape';
import { ruleDecision } from '../infra/schema';

export interface DecisionEvaluation {
  result: Record<string, unknown>;
  decisionKey: string;
  version: number;
}

export interface TenantDecisions {
  evaluate(key: string, input: Record<string, unknown>, asOf: string): Promise<DecisionEvaluation>;
}

export interface DecisionServiceOptions {
  /** Defaults to the process-wide pool from `getRulesSandbox()`. */
  sandbox?: RulesSandbox;
  /** Deadline of one evaluation. Defaults to the pool's `timeoutMs`. */
  timeoutMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Evaluates versioned decision tables. Other modules call
 * `forTenant(id).evaluate(key, input, asOf)`; `asOf` is `YYYY-MM-DD`. The evaluation runs in the
 * rules sandbox (technical plan D18): a timeout, a stuck or crashed sandbox process, or an engine
 * error throws `RulesEvaluationError` with a reason code.
 */
export class DecisionService {
  constructor(
    private readonly db: AppDatabase,
    private readonly options: DecisionServiceOptions = {},
  ) {}

  forTenant(tenantId: string): TenantDecisions {
    return { evaluate: (key, input, asOf) => this.evaluate(tenantId, key, input, asOf) };
  }

  private async evaluate(
    tenantId: string,
    key: string,
    input: Record<string, unknown>,
    asOf: string,
  ): Promise<DecisionEvaluation> {
    assertIsoDate(asOf, 'asOf');
    const prepared = prepareDecisionInput(input);
    // Newest version whose effective date has passed. Only this document is evaluated.
    const row = await withTenantSession(this.db, tenantId, async (tx) => {
      const [found] = await tx
        .select({ version: ruleDecision.version, content: ruleDecision.content })
        .from(ruleDecision)
        .where(
          and(
            eq(ruleDecision.tenantId, tenantId),
            eq(ruleDecision.decisionKey, key),
            lte(ruleDecision.effectiveFrom, asOf),
          ),
        )
        .orderBy(desc(ruleDecision.effectiveFrom), desc(ruleDecision.version))
        .limit(1);
      return found;
    });
    if (!row) {
      throw new DecisionNotFoundError(key, asOf);
    }
    assertDecisionDocument(row.content);
    let result: unknown;
    try {
      result = await (this.options.sandbox ?? getRulesSandbox()).evaluate(row.content, prepared, {
        timeoutMs: this.options.timeoutMs,
      });
    } catch (error) {
      if (error instanceof RulesEvaluationError) {
        throw new RulesEvaluationError(error.reason, `Decision ${key} version ${row.version}: ${error.message}`);
      }
      throw error;
    }
    if (!isRecord(result)) {
      throw new Error(`Decision ${key} returned a non-object result.`);
    }
    assertDecimalsUnchanged(prepared, result);
    return { result, decisionKey: key, version: row.version };
  }
}
