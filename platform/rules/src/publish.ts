import { and, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { checkDecisionDocument, type CheckDecisionOptions } from './check';
import { assertIsoDate } from './domain/document';
import { RulesInputError } from './domain/errors';
import { insertDecisionVersion } from '../infra/repository';
import { ruleDecision } from '../infra/schema';

export interface PublishDecision {
  tenantId: string;
  decisionKey: string;
  /** First date the new version applies, `YYYY-MM-DD`. Must be later than the current version's. */
  effectiveFrom: string;
  content: unknown;
}

/**
 * Publish the next version of a decision: an insert with the next version
 * number. Nothing is updated or deleted. Call it inside a tenant transaction
 * (`withTenantSession` or a scoped transaction) for `tenantId`. The document
 * must first pass `checkDecisionDocument` in the sandbox, within its check budget.
 */
export async function publishDecision(
  tx: AppDatabase,
  input: PublishDecision,
  options: CheckDecisionOptions = {},
): Promise<{ version: number }> {
  assertIsoDate(input.effectiveFrom, 'effectiveFrom');
  // Before any row is read, so the transaction holds no lock while the sandbox checks.
  await checkDecisionDocument(input.content, options);
  const [latest] = await tx
    .select({ version: ruleDecision.version, effectiveFrom: ruleDecision.effectiveFrom })
    .from(ruleDecision)
    .where(
      and(
        eq(ruleDecision.tenantId, input.tenantId),
        eq(ruleDecision.decisionKey, input.decisionKey),
      ),
    )
    .orderBy(desc(ruleDecision.version))
    .limit(1);
  if (latest && input.effectiveFrom <= latest.effectiveFrom) {
    throw new RulesInputError(
      `effectiveFrom must be after ${latest.effectiveFrom}, the date version ${latest.version} takes effect.`,
    );
  }
  const version = (latest?.version ?? 0) + 1;
  await insertDecisionVersion(tx, {
    tenantId: input.tenantId,
    decisionKey: input.decisionKey,
    version,
    effectiveFrom: input.effectiveFrom,
    content: input.content,
  });
  return { version };
}
