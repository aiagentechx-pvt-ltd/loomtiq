import type { SamplingPlan } from '@loomtiq/contracts';

/** The second person for a failed lot: decides whether more is inspected, and records no result. */
export const demoQualityLead = {
  code: 'quality-lead',
  name: 'Quality lead',
  permissionKeys: [
    'quality.request.view',
    'quality.request.edit',
    'quality.inspection.view',
    'quality.inspection.approve',
    'quality.disposition.save',
    // The plan's numbers hold for the whole tenant: only a lead assigned as Corporate sets them.
    'quality.sampling-plan.view',
    'quality.sampling-plan.edit',
    // Releasing or rejecting changes the status of the stock under the lead's own rights.
    'inventory.status-change.save',
  ],
} as const;

/** Takes 10 % of a lot, at least 3 rolls, and half of it once a roll fails. */
export const demoSamplingPlan = {
  method: 'percentage',
  basis: 'units',
  selection: 'systematic',
  percentage: '10',
  minimum: 3,
  flaggedUnitsJoin: true,
  onUnitFail: { action: 'raise', raisedPercentage: '50' },
} as const satisfies SamplingPlan;
