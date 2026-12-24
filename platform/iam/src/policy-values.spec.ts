import { PASSWORD_POLICY } from './password-policy.js';
import {
  applyPolicyPatch,
  checkPolicyPatch,
  layerPolicy,
  policyValuesOf,
  POLICY_FIELD_NAMES,
  POLICY_FIELDS,
} from './policy-values.js';

describe('policy defaults', () => {
  it('match the plan and the current password code', () => {
    const values = policyValuesOf(layerPolicy({}, null));
    expect(values.idleMinutes).toBe(5);
    expect(values.absoluteHours).toBe(12);
    expect(values.warnSeconds).toBe(60);
    expect(values.password.temporaryHours).toBe(24);
    expect(values.password.minLength).toBe(PASSWORD_POLICY.minLength);
    expect(values.password.temporaryHours * 3_600_000).toBe(PASSWORD_POLICY.temporaryPasswordTtlMs);
    expect(values.singleSessionPerChannel).toBe(true);
  });

  it('sit inside their own allowed range', () => {
    for (const field of POLICY_FIELD_NAMES) {
      expect(checkPolicyPatch({ [field]: POLICY_FIELDS[field].default })).toEqual([]);
    }
  });
});

describe('#613 floor sign-in policy defaults', () => {
  it('#613 TC1 gives the five floor values their defaults with source default', () => {
    const resolved = layerPolicy({}, null);
    expect(resolved['pin.length']).toEqual({ value: 4, source: 'default' });
    expect(resolved['floor.recentShown']).toEqual({ value: true, source: 'default' });
    expect(resolved['floor.recentCount']).toEqual({ value: 3, source: 'default' });
    expect(resolved['floor.codePinAllowed']).toEqual({ value: true, source: 'default' });
    expect(resolved['badge.lifetimeDays']).toEqual({ value: 365, source: 'default' });
    const values = policyValuesOf(resolved);
    expect(values.pin).toEqual({ length: 4 });
    expect(values.floor).toEqual({
      recentShown: true,
      recentCount: 3,
      codePinAllowed: true,
      signInsPerAddress: 30,
    });
    expect(values.badge).toEqual({ lifetimeDays: 365 });
  });

  it('#613 TC2 refuses a PIN length of 3 or 7 and accepts 4 and 6', () => {
    expect(checkPolicyPatch({ 'pin.length': 3 }).map((issue) => issue.field)).toEqual([
      'pin.length',
    ]);
    expect(checkPolicyPatch({ 'pin.length': 7 }).map((issue) => issue.field)).toEqual([
      'pin.length',
    ]);
    expect(checkPolicyPatch({ 'pin.length': 4 })).toEqual([]);
    expect(checkPolicyPatch({ 'pin.length': 6 })).toEqual([]);
  });
});

describe('#647 floor sign-ins from one address', () => {
  it('#647 TC14 allows 30 unless a customer sets 3 to 100', () => {
    expect(layerPolicy({}, null)['floor.signInsPerAddress']).toEqual({
      value: 30,
      source: 'default',
    });
    expect(checkPolicyPatch({ 'floor.signInsPerAddress': 3 })).toEqual([]);
    expect(checkPolicyPatch({ 'floor.signInsPerAddress': 100 })).toEqual([]);
    for (const outside of [2, 101]) {
      expect(checkPolicyPatch({ 'floor.signInsPerAddress': outside })).toEqual([
        { field: 'floor.signInsPerAddress', message: 'Enter a whole number from 3 to 100.' },
      ]);
    }
  });
});

describe('layerPolicy', () => {
  it('uses the default when no level sets a value', () => {
    const resolved = layerPolicy({}, {});
    expect(resolved.idleMinutes).toEqual({ value: 5, source: 'default' });
  });

  it('lets the customer level override the default', () => {
    const resolved = layerPolicy({ idleMinutes: 15 }, null);
    expect(resolved.idleMinutes).toEqual({ value: 15, source: 'customer' });
    expect(resolved.absoluteHours).toEqual({ value: 12, source: 'default' });
  });

  it('lets the application level override the customer level, and falls through per field', () => {
    const resolved = layerPolicy(
      { idleMinutes: 15, 'password.minLength': 12 },
      { idleMinutes: 30, warnSeconds: 90 },
    );
    expect(resolved.idleMinutes).toEqual({ value: 30, source: 'application' });
    expect(resolved['password.minLength']).toEqual({ value: 12, source: 'customer' });
    expect(resolved.warnSeconds).toEqual({ value: 90, source: 'application' });
    expect(resolved.absoluteHours).toEqual({ value: 12, source: 'default' });
  });

  it('keeps a false override: only an absent field falls through', () => {
    const resolved = layerPolicy({ keepSignedInAllowed: true }, { keepSignedInAllowed: false });
    expect(resolved.keepSignedInAllowed).toEqual({ value: false, source: 'application' });
  });

  it('ignores a stored value that is no longer allowed', () => {
    const resolved = layerPolicy({ idleMinutes: 9999 }, null);
    expect(resolved.idleMinutes).toEqual({ value: 5, source: 'default' });
  });
});

describe('applyPolicyPatch', () => {
  it('sets, removes with null, and leaves the rest alone', () => {
    const next = applyPolicyPatch(
      { idleMinutes: 15, warnSeconds: 90 },
      { idleMinutes: null, absoluteHours: 8 },
    );
    expect(next).toEqual({ warnSeconds: 90, absoluteHours: 8 });
  });
});

describe('checkPolicyPatch', () => {
  it('reports one issue per field out of range, and none for null', () => {
    const issues = checkPolicyPatch({
      idleMinutes: 0,
      absoluteHours: 25,
      warnSeconds: 14.5,
      'password.minLength': 7,
      'throttle.attempts': null,
      'mfa.requiredForPrivileged': 'yes',
    });
    expect(issues.map((issue) => issue.field)).toEqual([
      'idleMinutes',
      'absoluteHours',
      'warnSeconds',
      'password.minLength',
      'mfa.requiredForPrivileged',
    ]);
  });

  it('refuses a name that is not a policy value', () => {
    expect(checkPolicyPatch({ nope: 1 })).toHaveLength(1);
  });
});
