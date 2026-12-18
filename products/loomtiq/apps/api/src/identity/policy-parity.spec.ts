import { POLICY_APPLICATIONS, POLICY_FIELDS } from '@loomtiq/iam';
import {
  applications,
  flattenPolicyPatch,
  policyFieldApplications,
  policyRanges,
  updatePolicySchema,
} from '@loomtiq/contracts';

/**
 * The contract and IAM each state the applications and the ranges, because the access module and the
 * web app cannot import IAM. This keeps the two from drifting apart.
 */
describe('policy contract and IAM agree', () => {
  it('on the applications', () => {
    expect(applications.map((application) => ({ ...application }))).toEqual(
      POLICY_APPLICATIONS.map((application) => ({ ...application })),
    );
  });

  it('on the range of every whole-number value', () => {
    const ranged = Object.entries(POLICY_FIELDS).flatMap(([name, definition]) =>
      definition.kind === 'integer' ? [[name, definition] as const] : [],
    );
    expect(ranged.map(([name]) => name).sort()).toEqual(Object.keys(policyRanges).sort());
    for (const [name, definition] of ranged) {
      expect(policyRanges[name as keyof typeof policyRanges]).toEqual({
        min: definition.min,
        max: definition.max,
      });
    }
  });

  it('#659 TC2 on the application levels that read each value', () => {
    const inIam = Object.fromEntries(
      Object.entries(POLICY_FIELDS).map(([name, definition]) => [
        name,
        [...definition.applications],
      ]),
    );
    const inContract = Object.fromEntries(
      Object.entries(policyFieldApplications).map(([name, levels]) => [name, [...levels]]),
    );
    expect(inContract).toEqual(inIam);
  });

  it('on every value name: the contract accepts exactly the names IAM holds', () => {
    const sample: Record<string, unknown> = {};
    for (const [name, definition] of Object.entries(POLICY_FIELDS)) {
      const value = definition.default;
      const [head, tail] = name.split('.');
      if (tail === undefined) {
        sample[name] = value;
      } else {
        const nested = (sample[head ?? ''] ?? {}) as Record<string, unknown>;
        nested[tail] = value;
        sample[head ?? ''] = nested;
      }
    }
    const parsed = updatePolicySchema.parse({ application: null, values: sample, version: 0 });
    expect(Object.keys(flattenPolicyPatch(parsed.values)).sort()).toEqual(
      Object.keys(POLICY_FIELDS).sort(),
    );
  });
});
