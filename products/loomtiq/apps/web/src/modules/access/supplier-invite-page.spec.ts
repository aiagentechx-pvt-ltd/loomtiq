import { loadSupplierChoices } from './supplier-invite-page';

const SUPPLIER = { id: '77777777-7777-4777-8777-777777777771', code: 'SUP-0001', name: 'First' };

describe('SUP-W04 supplier invite page', () => {
  it('SUP-W04 TC2 reads the supplier pick list from the purchasing read the buyer screens use', async () => {
    const send = vi.fn(async () => Response.json({ ['data']: { rows: [SUPPLIER] } }));
    await expect(loadSupplierChoices(send)).resolves.toEqual([SUPPLIER]);
    expect(send).toHaveBeenCalledWith('/v1/purchasing/open-order-lines/suppliers', {
      credentials: 'same-origin',
    });
  });

  it('SUP-W04 TC2 reports a refused or unreadable supplier list as null', async () => {
    await expect(
      loadSupplierChoices(async () => new Response('{}', { status: 403 })),
    ).resolves.toBeNull();
    await expect(
      loadSupplierChoices(async () => Response.json({ ['data']: 1 })),
    ).resolves.toBeNull();
  });
});
