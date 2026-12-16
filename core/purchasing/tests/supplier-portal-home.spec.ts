import { supplierPortalErrors } from '@loomtiq/contracts';
import { readSupplierPortalHome } from '../application/read-supplier-portal-home';
import { idleReader } from './idle-callers';

describe('the supplier portal home read', () => {
  it('SUP-U03 TC3 refuses a caller with no supplier before it reads anything', async () => {
    const refusal = {
      refusalCode: supplierPortalErrors.notASupplierUser.code,
      contractMessage: supplierPortalErrors.notASupplierUser.message,
    };
    await expect(readSupplierPortalHome(idleReader(null))).rejects.toMatchObject(refusal);
  });
});
