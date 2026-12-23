import { toFloorDeviceAnswer } from './floor-device-read.js';
import { hashFloorCredential, newFloorCredential } from './floor-device.js';
import { layerPolicy, policyValuesOf } from './policy-values.js';

const ANSWER_FIELDS = [
  'absoluteHours',
  'branchId',
  'codePinAllowed',
  'idleMinutes',
  'locationLabel',
  'pinLength',
  'recent',
  'warnSeconds',
];

describe('floor device read answer', () => {
  it('IAM-F04 TC4 holds only the place, the policy and the recent names, never a credential, hash or token', () => {
    const credential = newFloorCredential();
    const credentialHash = hashFloorCredential(credential);
    // A device row and a recent entry that carry more than they should: none of it may reach the answer.
    const device = {
      locationLabel: 'Gate 2',
      branchId: 'branch-1',
      credentialHash,
      credential,
    };
    const recent = [
      { userId: 'user-1', displayName: 'Asha Rao', initials: 'AR', pinHash: 'scrypt$x' },
    ];
    const policy = policyValuesOf(layerPolicy({ idleMinutes: 9 }, { 'pin.length': 6 }));

    const answer = toFloorDeviceAnswer(device, policy, recent);

    expect(Object.keys(answer).sort()).toEqual(ANSWER_FIELDS);
    expect(answer.recent.map((person) => Object.keys(person).sort())).toEqual([
      ['displayName', 'initials', 'userId'],
    ]);
    expect(answer).toEqual({
      locationLabel: 'Gate 2',
      branchId: 'branch-1',
      pinLength: 6,
      codePinAllowed: true,
      idleMinutes: 9,
      absoluteHours: 12,
      warnSeconds: 60,
      recent: [{ userId: 'user-1', displayName: 'Asha Rao', initials: 'AR' }],
    });
    const text = JSON.stringify(answer);
    for (const secret of [credential, credentialHash, 'scrypt$x']) {
      expect(text).not.toContain(secret);
    }
  });
});
