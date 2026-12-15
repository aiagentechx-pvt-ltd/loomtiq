import 'reflect-metadata';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { inviteSupplierUserSchema, supplierUserPaths } from '@loomtiq/contracts';
import { stripClientScope } from '@loomtiq/write';
import { SupplierUsersController } from '../api/supplier-users.controller';
import { permissions, supplierUsersSave } from '../domain/permissions';
import {
  firstKeyOutside,
  inviteCommandBody,
  inviteCommandSchema,
  loginStartsWithSupplierCode,
} from '../domain/supplier-users';

describe('supplier invitation rules (SUP-A04)', () => {
  it('SUP-A04 TC1 the invite key is registered as access.supplier-users.save', () => {
    expect(permissionKey(supplierUsersSave)).toBe('access.supplier-users.save');
    const catalogue = new PermissionCatalogue();
    expect(() => catalogue.register(permissions)).not.toThrow();
    expect(catalogue.list().map((item) => permissionKey(item))).toContain(
      'access.supplier-users.save',
    );
  });

  it('SUP-A04 TC5 the invite route is the contract path', () => {
    expect(Reflect.getMetadata('path', SupplierUsersController.prototype.invite)).toBe(
      supplierUserPaths.invite.replace('/v1/access/', ''),
    );
  });

  it('SUP-A04 TC1 the command body keeps every branch after the write pipeline strips scope keys', () => {
    const wire = {
      commandId: '0190a000-0000-7000-8000-000000000001',
      partyId: '0190a000-0000-7000-8000-000000000002',
      loginId: 'SUP-0001.asha',
      displayName: 'Asha',
      roleId: '0190a000-0000-7000-8000-000000000003',
      branchIds: ['0190a000-0000-7000-8000-00000000000a', '0190a000-0000-7000-8000-00000000000b'],
      defaultBranchId: '0190a000-0000-7000-8000-00000000000a',
      identityCheck: {
        checkedBy: 'Buyer One',
        method: 'video-call',
        checkedAt: '2026-12-15T09:00:00.000Z',
      },
    };
    const parsed = inviteSupplierUserSchema.parse(wire);
    expect(inviteSupplierUserSchema.safeParse(stripClientScope(wire)).success).toBe(false);
    const internal = inviteCommandSchema.parse(stripClientScope(inviteCommandBody(parsed)));
    expect(internal.branches).toEqual(wire.branchIds);
  });

  it.each([
    ['SUP-0001.asha', 'SUP-0001', true],
    ['sup-0001.Asha', 'SUP-0001', true],
    ['SUP-0001.', 'SUP-0001', false],
    ['SUP-0001asha', 'SUP-0001', false],
    ['asha', 'SUP-0001', false],
    ['SUP-00012.asha', 'SUP-0001', false],
  ])(
    'SUP-A04 TC2 login %s for supplier %s starts with its code and a dot: %s',
    (login, code, ok) => {
      expect(loginStartsWithSupplierCode(login, code)).toBe(ok);
    },
  );

  it('SUP-A04 TC2 the first held key outside the supplier list is named', () => {
    const allowed = ['purchasing.supplier-portal.view', 'purchasing.gate-pass.save'];
    expect(firstKeyOutside(['purchasing.gate-pass.save'], allowed)).toBeNull();
    expect(firstKeyOutside([], allowed)).toBeNull();
    expect(
      firstKeyOutside(
        ['purchasing.supplier-portal.view', 'purchasing.goods-receipt.save', 'access.users.view'],
        allowed,
      ),
    ).toBe('purchasing.goods-receipt.save');
  });
});
