import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { publishDecision } from './publish';
import { withTenantSession } from './session.sql-escape';
import { decisionTemplates } from './templates';
import { ruleDecision } from '../infra/schema';

/** Early enough that any real business date finds the starting version. */
const SEED_EFFECTIVE_FROM = '2000-01-01';

/**
 * Give a new tenant version 1 of every sample template. A key the tenant
 * already has is left alone, so running it twice, or after the tenant
 * published its own version, changes nothing.
 */
export async function seedTenantDecisions(
  db: AppDatabase,
  tenantId: string,
): Promise<{ inserted: number }> {
  return withTenantSession(db, tenantId, async (tx) => {
    let inserted = 0;
    for (const template of decisionTemplates) {
      const existing = await tx
        .select({ id: ruleDecision.id })
        .from(ruleDecision)
        .where(and(eq(ruleDecision.tenantId, tenantId), eq(ruleDecision.decisionKey, template.key)))
        .limit(1);
      if (existing.length === 0) {
        await publishDecision(tx, {
          tenantId,
          decisionKey: template.key,
          effectiveFrom: SEED_EFFECTIVE_FROM,
          content: template.content,
        });
        inserted += 1;
      }
    }
    return { inserted };
  });
}
