import {
  createCompanySchema,
  companyAlreadyExists,
  companyLegalCompany,
  updateCompanySchema,
} from '../src/company';

const legal = {
  registeredName: 'Demo Textiles (Pvt) Ltd',
  registrationNo: 'PV-100',
  taxNo: 'VAT-100',
  registeredAddress: '1 Harbour Road',
};

describe('Company commands', () => {
  it('stores code and name exactly as typed', () => {
    expect(createCompanySchema.parse({ code: 'Demo', name: ' North ', ...legal })).toEqual({
      code: 'Demo',
      name: ' North ',
      ...legal,
    });
    expect(companyAlreadyExists).toBe('Already exists');
  });

  it('rejects a code with spaces and a blank name', () => {
    expect(createCompanySchema.safeParse({ code: 'Ac me', name: 'North', ...legal }).success).toBe(
      false,
    );
    expect(createCompanySchema.safeParse({ code: 'Demo', name: '   ', ...legal }).success).toBe(
      false,
    );
    expect(
      createCompanySchema.safeParse({
        ...legal,
        code: 'Demo',
        name: 'North',
        registeredName: '   ',
      }).success,
    ).toBe(false);
  });

  it('keeps code off the update body and leaves Export and customs null', () => {
    const parsed = updateCompanySchema.parse({
      name: 'North',
      ...legal,
      version: 2,
      code: 'OTHER',
    });
    expect(parsed).toEqual({ name: 'North', ...legal, version: 2 });
    expect('code' in parsed).toBe(false);
    expect(companyLegalCompany(legal)).toMatchObject({
      ...legal,
      exportCode: null,
      customsCode: null,
    });
  });
});
