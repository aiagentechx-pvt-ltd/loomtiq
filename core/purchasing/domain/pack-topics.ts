import { packageIssueReasonsPackSchema } from './package-issue-pack';
import { packageWeightPackSchema } from './package-weight-pack';

/** Every pack topic this module reads, by the topic's file name in a pack. */
export const purchasingPackTopics = {
  'package-issue-reasons': packageIssueReasonsPackSchema,
  'package-weight': packageWeightPackSchema,
};
