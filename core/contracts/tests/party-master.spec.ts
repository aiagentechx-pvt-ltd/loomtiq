import { createMasterPartySchema } from '../src/party-master';

const party = { code: 'SUP-1', name: 'North Supplies' };

describe('create party', () => {
  it('DEMO-C1 TC7 refuses a blank name, a code with a space, a long code and an unknown role', () => {
    expect(createMasterPartySchema.safeParse({ ...party, name: '  ' }).success).toBe(false);
    expect(createMasterPartySchema.safeParse({ ...party, code: 'SUP 1' }).success).toBe(false);
    expect(createMasterPartySchema.safeParse({ ...party, code: 'x'.repeat(41) }).success).toBe(
      false,
    );
    expect(createMasterPartySchema.safeParse({ ...party, role: 'customer' }).success).toBe(false);
  });

  it('DEMO-C1 TC7 defaults the role to supplier', () => {
    expect(createMasterPartySchema.parse(party).role).toBe('supplier');
  });
});
