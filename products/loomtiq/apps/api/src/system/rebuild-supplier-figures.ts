import { supplierPeriodRebuilder } from './supplier-period-providers';
import { runWhenStarted, type TenantCommand } from './tenant-command';

/** Makes the supplier figures of a tenant again from its events, and counts the events they hold. */
export const rebuildSupplierFiguresCommand: TenantCommand<number> = {
  name: 'rebuild-supplier-figures',
  question: 'Make these supplier figures again?',
  preview: () => Promise.resolve('its supplier figures are deleted and made again from its events'),
  run: async (system, tenantId) => {
    try {
      return await supplierPeriodRebuilder(system)(tenantId);
    } catch (error) {
      throw new Error(
        `The supplier figures of tenant ${tenantId} may be partly filled. Run the command again.`,
        { cause: error },
      );
    }
  },
  describeResult: (events) => `made again from ${events} events`,
};

runWhenStarted(rebuildSupplierFiguresCommand);
