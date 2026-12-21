import { commandOptions, reader } from '../api/controller-support';
import { signedIn, type PurchasingRequest } from '../api/request';
import { branchId, idleDeps, verifiedAuth } from './idle-callers';

const supplierId = '0199b2a0-7c31-7abc-8def-0000000000a1';

function requestOf(party: { id: string } | null): PurchasingRequest {
  return {
    accessPrincipal: {
      loginId: 'asha',
      permissions: new Set<string>(),
      auth: verifiedAuth,
      activeBranchId: branchId,
      party,
    },
  };
}

describe('the signed-in principal carries the supplier it acts for', () => {
  it('SUP-U02 TC6 gives a supplier principal its party id in the read caller and the command options', async () => {
    const request = requestOf({ id: supplierId });
    const deps = idleDeps();
    expect(signedIn(request).partyId).toBe(supplierId);
    expect(reader(request, deps).partyId).toBe(supplierId);
    expect((await commandOptions(signedIn(request), deps)).partyId).toBe(supplierId);
  });

  it('SUP-U02 TC6 gives our staff no party id', async () => {
    const request = requestOf(null);
    const deps = idleDeps();
    expect(signedIn(request).partyId).toBeNull();
    expect(reader(request, deps).partyId).toBeNull();
    expect((await commandOptions(signedIn(request), deps)).partyId).toBeNull();
  });
});
