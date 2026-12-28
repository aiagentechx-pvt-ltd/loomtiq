import { packageIssueReasonsPackSchema } from './package-issue-pack';
import { packageWeightPackSchema } from './package-weight-pack';
import { restClosurePackSchema } from './rest-closure-pack';

/** Every pack topic this module reads, by the topic's file name in a pack. */
export const purchasingPackTopics = {
  'package-issue-reasons': packageIssueReasonsPackSchema,
  'package-weight': packageWeightPackSchema,
  'rest-closure': restClosurePackSchema,
};
