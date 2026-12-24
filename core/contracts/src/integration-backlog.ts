import { z } from 'zod';
import { count } from './purchasing-refs';
import { measureMessages } from './report-period';

export const integrationBacklogPaths = { backlog: '/v1/integration/backlog' } as const;

/** Documents of the active branch that have not reached the other system, over all its connections. */
export const integrationBacklogSchema = z
  .object({
    /** On their way: queued, sending or waiting for the next try. */
    pending: count,
    /** In the error queue (`errorQueueStatuses`): they need a person. */
    failed: count,
    /** Of both, those queued more than 24 hours ago. */
    olderThanOneDay: count,
  })
  .refine(({ pending, failed, olderThanOneDay }) => olderThanOneDay <= pending + failed, {
    message: measureMessages.partAboveWhole,
    path: ['olderThanOneDay'],
  });

export type IntegrationBacklog = z.infer<typeof integrationBacklogSchema>;
