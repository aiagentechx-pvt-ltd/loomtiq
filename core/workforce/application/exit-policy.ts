import type { AppDatabase } from '@loomtiq/db';
import type { ExitPolicy } from '@loomtiq/contracts';
import { defaultExitPolicy } from '../domain/exit-policy';

/**
 * The one place the exit policy is read. It runs inside the caller's
 * transaction so a settings table can be read in the same snapshot.
 */
export type ExitPolicySource = (tx: AppDatabase, tenantId: string) => Promise<ExitPolicy>;

/**
 * Until tenant settings exist every tenant has the default, which is
 * `manual`. The settings work replaces this function.
 *
 * TODO: read the tenant's setting here, in `tx`, and delete the default. Nothing else in the
 * module reads a policy.
 */
export const exitPolicyFor: ExitPolicySource = () => Promise.resolve(defaultExitPolicy);
