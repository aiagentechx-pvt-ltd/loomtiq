import { authorisedBranchSchema, signInInfoSchema } from '../src';

describe('sign-in contracts', () => {
  it('reads the public sign-in information with every key the contract names', () => {
    const info = {
      customerName: 'Sunrise Foods',
      notices: [
        { when: '2026-11-21T22:00:00.000Z/2026-11-21T23:30:00.000Z', what: 'Maintenance.' },
      ],
      footer: { company: null, supportContact: null, businessDate: null, environment: null },
    };
    expect(signInInfoSchema.parse(info)).toEqual(info);
  });

  it('refuses information with a missing footer key', () => {
    expect(
      signInInfoSchema.safeParse({ customerName: 'A', notices: [], footer: { company: null } })
        .success,
    ).toBe(false);
  });

  it('reads an authorised branch', () => {
    const branch = {
      id: '0198f3c2-3a5e-7d3b-9c1e-5b1d2f3a4c5d',
      code: 'B01',
      name: 'Main',
      isDefault: true,
      division: null,
    };
    expect(authorisedBranchSchema.parse(branch)).toEqual(branch);
    expect(authorisedBranchSchema.safeParse({ ...branch, id: 'x' }).success).toBe(false);
  });
});
