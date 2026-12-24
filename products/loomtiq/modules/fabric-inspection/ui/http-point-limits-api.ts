import {
  standardLimitsPaths,
  standardLimitsSchema,
  standardPackLimitsListSchema,
  tenantLimitsSchema,
  type ClearStandardLimitsInput,
  type SetStandardLimitsInput,
  type StandardLimits,
  type StandardPackLimits,
  type TenantLimits,
} from '@loomtiq/contracts';
import { createScreenHttp } from '@loomtiq/ui/form';
import { withPathId, type WriteFailureBody } from '@loomtiq/write/envelope';

export type LimitsOutcome =
  { ok: true; result: TenantLimits } | { ok: false; failure: WriteFailureBody };

/** The limits a tenant sets for the standards of its pack. */
export interface PointLimitsApi {
  /** The standards that have limits to set, with the pack's value of each. */
  standards(): Promise<StandardPackLimits[]>;
  read(standardCode: string): Promise<StandardLimits>;
  save(standardCode: string, command: SetStandardLimitsInput): Promise<LimitsOutcome>;
  clear(standardCode: string, command: ClearStandardLimitsInput): Promise<LimitsOutcome>;
}

const failureMessage = 'The point limits could not be loaded.';

/** Browser client for the limits routes. The shell proxies `/v1` to the api. */
export function httpPointLimitsApi(fetchImpl: typeof fetch = fetch): PointLimitsApi {
  const http = createScreenHttp(fetchImpl);
  const pathOf = (path: string, standardCode: string) =>
    withPathId(path, '{standardCode}', standardCode);

  return {
    standards: () =>
      http.read(standardLimitsPaths.list, { schema: standardPackLimitsListSchema, failureMessage }),
    read: (standardCode) =>
      http.read(pathOf(standardLimitsPaths.limits, standardCode), {
        schema: standardLimitsSchema,
        failureMessage,
      }),
    save: (standardCode, command) =>
      http.command(pathOf(standardLimitsPaths.limits, standardCode), command, tenantLimitsSchema),
    clear: (standardCode, command) =>
      http.command(pathOf(standardLimitsPaths.clear, standardCode), command, tenantLimitsSchema),
  };
}
