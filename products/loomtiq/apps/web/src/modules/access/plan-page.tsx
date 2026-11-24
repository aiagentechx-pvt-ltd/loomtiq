import { useMemo } from 'react';
import { PlanUsageScreen, createHttpPlanApi } from '@loomtiq/access/ui';

/** Route chunk for the read-only "Plan and usage" panel. */
export default function PlanPage() {
  const api = useMemo(() => createHttpPlanApi(), []);
  return <PlanUsageScreen api={api} />;
}
