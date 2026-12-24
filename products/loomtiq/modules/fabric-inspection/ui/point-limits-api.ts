import type { z } from 'zod';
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
import {
  readCommandRefusal,
  readWriteSuccessData,
  withPathId,
  type WriteFailureBody,
} from '@loomtiq/write/envelope';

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

/** Browser client for the limits routes. The shell proxies `/v1` to the api. */
export function httpPointLimitsApi(fetchImpl: typeof fetch = fetch): PointLimitsApi {
  const send = (path: string, init: RequestInit = {}) =>
    fetchImpl(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...init.headers },
    });

  async function read<Result>(path: string, schema: z.ZodType<Result>): Promise<Result> {
    const response = await send(path);
    if (!response.ok) {
      throw new Error(`The point limits could not be loaded: ${path} answered ${response.status}.`);
    }
    return schema.parse(await readWriteSuccessData(response));
  }

  async function change(path: string, init: RequestInit): Promise<LimitsOutcome> {
    const response = await send(path, init);
    if (!response.ok) {
      return { ok: false, failure: await readCommandRefusal(response) };
    }
    return { ok: true, result: tenantLimitsSchema.parse(await readWriteSuccessData(response)) };
  }

  const pathOf = (path: string, standardCode: string) =>
    withPathId(path, '{standardCode}', standardCode);

  return {
    standards: () => read(standardLimitsPaths.list, standardPackLimitsListSchema),
    read: (standardCode) =>
      read(pathOf(standardLimitsPaths.limits, standardCode), standardLimitsSchema),
    save: (standardCode, command) =>
      change(pathOf(standardLimitsPaths.limits, standardCode), {
        method: 'PUT',
        body: JSON.stringify(command),
      }),
    clear: (standardCode, command) =>
      change(pathOf(standardLimitsPaths.clear, standardCode), {
        method: 'POST',
        body: JSON.stringify(command),
      }),
  };
}
