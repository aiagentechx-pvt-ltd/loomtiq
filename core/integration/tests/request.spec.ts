import { AuthErrorCode } from '@loomtiq/auth';
import { WriteError } from '@loomtiq/write';
import { activeBranch, assertSameIds } from '../api/request';

describe('an address and its body', () => {
  it('#494 TC2 agree when every id of the address is in the body', () => {
    expect(() => {
      assertSameIds({ connectionId: 'a', state: 'on' }, { connectionId: 'a' });
    }).not.toThrow();
  });

  it.each([[{ connectionId: 'b' }], [{}], [null], ['a']])(
    '#494 TC2 are refused when the body is %j',
    (body) => {
      expect(() => {
        assertSameIds(body, { connectionId: 'a' });
      }).toThrow(WriteError);
    },
  );
});

describe('the active branch', () => {
  const signedIn = {
    loginId: 'clerk',
    permissions: new Set<string>(),
    auth: { tenantId: 'tenant', userId: 'clerk', assignment: { level: 'corporate' as const } },
  };

  it('#1279 TC5 is the branch the person works at', () => {
    expect(activeBranch({ ...signedIn, activeBranchId: 'branch' })).toBe('branch');
  });

  it('#1279 TC5 is refused when the person has chosen none', () => {
    expect(() => activeBranch({ ...signedIn, activeBranchId: null })).toThrow(
      expect.objectContaining({ code: AuthErrorCode.outsideScope }),
    );
  });
});
