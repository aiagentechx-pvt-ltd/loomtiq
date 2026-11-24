import { exitPolicies, type EmployeeStatus, type ExitPolicy } from '@loomtiq/contracts';
import { decideExit, defaultExitPolicy, policyReason, type ExitTrigger } from '../domain';

const triggers: ExitTrigger[] = ['separation_approved', 'fnf_settled'];

describe('exit policy', () => {
  it('is manual until tenant settings exist', () => {
    expect(defaultExitPolicy).toBe('manual');
  });

  it('knows the three policies', () => {
    expect([...exitPolicies]).toEqual(['manual', 'on_separation_approved', 'on_fnf_settled']);
  });

  it('manual never changes the status', () => {
    for (const trigger of triggers) {
      expect(decideExit('manual', trigger, 'active')).toEqual({ makeInactive: false });
    }
  });

  it('on_separation_approved fires on approval only', () => {
    expect(decideExit('on_separation_approved', 'separation_approved', 'active')).toEqual({
      makeInactive: true,
      trigger: 'policy_on_separation_approved',
    });
    expect(decideExit('on_separation_approved', 'fnf_settled', 'active')).toEqual({
      makeInactive: false,
    });
  });

  it('on_fnf_settled fires on settlement only', () => {
    expect(decideExit('on_fnf_settled', 'fnf_settled', 'active')).toEqual({
      makeInactive: true,
      trigger: 'policy_on_fnf_settled',
    });
    expect(decideExit('on_fnf_settled', 'separation_approved', 'active')).toEqual({
      makeInactive: false,
    });
  });

  it('leaves an employee who is already inactive alone under every policy', () => {
    const inactive: EmployeeStatus = 'inactive';
    for (const policy of exitPolicies satisfies readonly ExitPolicy[]) {
      for (const trigger of triggers) {
        expect(decideExit(policy, trigger, inactive)).toEqual({ makeInactive: false });
      }
    }
  });

  it('stores a reason code, which the screen translates', () => {
    expect(policyReason('separation_approved')).toBe('separation_approved');
    expect(policyReason('fnf_settled')).toBe('fnf_settled');
  });
});
