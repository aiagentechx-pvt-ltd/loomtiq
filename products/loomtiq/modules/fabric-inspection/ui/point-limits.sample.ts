import type { StandardLimits, TenantLimits } from '@loomtiq/contracts';
import type { PointLimitsApi } from './http-point-limits-api';

/** The four-point standard with no limits of the tenant's own, on a day of the sample. */
export const samplePackLimits: StandardLimits = {
  standardCode: 'four_point_woven',
  label: 'Four-point, woven fabric',
  packLimits: { unit_pass: '28', unit_tolerance: '40', lot_average: '20' },
  asOf: '2026-12-24',
  current: null,
  planned: null,
};

/** A stricter pass limit and lot average, in use since the start of the month. */
export const sampleOwnLimits: TenantLimits = {
  limits: { unit_pass: '24', lot_average: '18.5' },
  validFrom: '2026-12-01',
  validTo: null,
  version: 3,
};

/** Limits planned for the new year. */
export const samplePlannedLimits: TenantLimits = {
  limits: { unit_pass: '22', unit_tolerance: '36', lot_average: '18' },
  validFrom: '2027-01-04',
  validTo: null,
  version: 4,
};

/** Keeps the limits in memory. A save starts now or is planned, by its date against `asOf`. */
export class SamplePointLimitsApi implements PointLimitsApi {
  constructor(private limits: StandardLimits = samplePackLimits) {}

  standards: PointLimitsApi['standards'] = () => {
    const { standardCode, label, packLimits } = this.limits;
    return Promise.resolve([{ standardCode, label, packLimits }]);
  };

  read: PointLimitsApi['read'] = () => Promise.resolve(this.limits);

  save: PointLimitsApi['save'] = (_standardCode, command) => {
    const { asOf } = this.limits;
    const { limits, validFrom = asOf, version } = command;
    const saved = { limits, validFrom, validTo: null, version: (version ?? 0) + 1 };
    this.limits = { ...this.limits, [validFrom > asOf ? 'planned' : 'current']: saved };
    return Promise.resolve({ ok: true, result: saved });
  };

  clear: PointLimitsApi['clear'] = (_standardCode, { endsOn = this.limits.asOf }) => {
    const { current, planned } = this.limits;
    const ended = planned ?? current;
    if (ended === null) {
      throw new Error('The sample has no limits to clear.');
    }
    this.limits = { ...this.limits, [planned === null ? 'current' : 'planned']: null };
    return Promise.resolve({ ok: true, result: { ...ended, validTo: endsOn } });
  };
}
