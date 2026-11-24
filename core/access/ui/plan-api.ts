import { planUsageSchema, type PlanUsageData } from '@loomtiq/contracts';
import { writeFailureSchema } from '@loomtiq/write/envelope';
import type { AdminResult } from './admin-api';

export type PlanUsage = PlanUsageData;

export interface PlanApi {
  readPlan(): Promise<AdminResult<PlanUsage>>;
}

/** Browser client for `GET /access/plan`. */
export function createHttpPlanApi(): PlanApi {
  return {
    async readPlan() {
      const response = await fetch('/access/plan', { credentials: 'same-origin' });
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      if (response.ok && typeof body === 'object' && body !== null && 'data' in body) {
        const plan = planUsageSchema.safeParse((body as { data: unknown }).data);
        if (plan.success) {
          return { ok: true, data: plan.data };
        }
      }
      const failure = writeFailureSchema.safeParse(body);
      return {
        ok: false,
        failure: failure.success
          ? { code: failure.data.code, message: failure.data.message }
          : { code: 'WRITE-001', message: 'The request is not valid.' },
      };
    },
  };
}
