import { z } from 'zod';

/**
 * The tenant's plan and what is in use, as `GET /access/plan` returns it (inside `{ data }`).
 * Read only. Published to the frontend.
 */
export const planUsageSchema = z.object({
  product: z.string(),
  planCode: z.string(),
  /** The state in force today: an active plan whose end date has passed is `expired`. */
  state: z.enum(['active', 'suspended', 'expired']),
  /** `YYYY-MM-DD`. Null for the default plan, which has no start date. */
  validFrom: z.string().nullable(),
  validTo: z.string().nullable(),
  /** True while no plan has been applied: every feature and no limits are in force. */
  isDefault: z.boolean(),
  /** Empty for the default plan, which includes every feature rather than a list. */
  features: z.array(z.string()),
  resources: z.array(
    z.object({
      /** `named-user`, `site` or another resource kind. */
      kind: z.string(),
      /** Null means unlimited. */
      limit: z.number().int().nullable(),
      inUse: z.number().int(),
    }),
  ),
});

export type PlanUsageData = z.infer<typeof planUsageSchema>;
