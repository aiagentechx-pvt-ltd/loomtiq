import { asc } from 'drizzle-orm';
import { permissionKey } from '@loomtiq/auth';
import { asUser, type SeededTenant } from '@loomtiq/testing';
import { projectSupplierPeriods } from '../../application/project-supplier-period';
import { supplierPeriodSave } from '../../domain/permissions';
import { supplierPeriodStat } from '../../infra/supplier-period-schema';
import { callerOf, database } from './request-fixtures';

export const PROJECTOR_GRANTED: ReadonlySet<string> = new Set([permissionKey(supplierPeriodSave)]);
export const neverStop = new AbortController().signal;

/** Projects what is new, as the host's job does for a tenant. */
export async function project(tenant: SeededTenant): Promise<number> {
  const caller = await callerOf(tenant.users.corporate, PROJECTOR_GRANTED);
  return projectSupplierPeriods(caller, { from: 'new', stop: neverStop });
}

/** The figures of a tenant, without the columns that say who wrote them and when. */
export const storedFigures = (tenant: SeededTenant) =>
  asUser(database, tenant.users.corporate, (tx) =>
    tx
      .select({
        supplierId: supplierPeriodStat.supplierId,
        itemClass: supplierPeriodStat.itemClass,
        month: supplierPeriodStat.month,
        headlineMeasureCode: supplierPeriodStat.headlineMeasureCode,
        lotsInspected: supplierPeriodStat.lotsInspected,
        lotsRejected: supplierPeriodStat.lotsRejected,
        lotsDecided: supplierPeriodStat.lotsDecided,
        lotsPassedFirstTime: supplierPeriodStat.lotsPassedFirstTime,
        lotsScored: supplierPeriodStat.lotsScored,
        scoreTotal: supplierPeriodStat.scoreTotal,
      })
      .from(supplierPeriodStat)
      .orderBy(
        asc(supplierPeriodStat.supplierId),
        asc(supplierPeriodStat.itemClass),
        asc(supplierPeriodStat.month),
        asc(supplierPeriodStat.headlineMeasureCode),
      ),
  );
