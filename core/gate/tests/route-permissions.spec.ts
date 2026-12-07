import 'reflect-metadata';
import { REQUIRED_PERMISSION, permissionKey } from '@loomtiq/auth';
import { GateController } from '../api/gate.controller';
import { permissions } from '../domain/permissions';

function requiredKey(method: string): unknown {
  const handler = (GateController.prototype as unknown as Record<string, unknown>)[method];
  return Reflect.getMetadata(REQUIRED_PERMISSION, handler as object);
}

describe('gate routes check their own action', () => {
  it.each([['recordGateIn', 'gate.visit.save']])(
    '#116 TC7 %s requires %s, a registered key',
    (method, key) => {
      expect(requiredKey(method)).toBe(key);
      expect(permissions.map(permissionKey)).toContain(key);
    },
  );
});
