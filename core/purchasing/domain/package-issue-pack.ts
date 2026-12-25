import { z } from 'zod';
import { packReasonsSchema } from './pack-reasons';

/** The pack topic `package-issue-reasons`: why a clerk may flag a package while receiving. */
export const packageIssueReasonsPackSchema = z.object({ reasons: packReasonsSchema });

export type PackageIssueReasonsPack = z.infer<typeof packageIssueReasonsPackSchema>;
