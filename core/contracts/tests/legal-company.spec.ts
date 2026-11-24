import { legalCompanySchema, snapshotLegalCompany, type LegalCompany } from '../src/legal-company';

const sourceId = '018f4d1a-7c3a-7000-8000-000000000001';

function company(overrides: Partial<LegalCompany> = {}): LegalCompany {
  return legalCompanySchema.parse({
    registeredName: ' Brightloom Textiles Ltd ',
    registrationNo: 'PV-123',
    taxNo: 'VAT-123',
    registeredAddress: 'Main Branch\nIndia',
    ...overrides,
  });
}

describe('legal company value', () => {
  it('uses one shape and turns blank branch codes into null', () => {
    const parsed = company({ exportCode: '  ', customsCode: null });
    expect(parsed).toEqual({
      registeredName: 'Brightloom Textiles Ltd',
      registrationNo: 'PV-123',
      taxNo: 'VAT-123',
      registeredAddress: 'Main Branch\nIndia',
      exportCode: null,
      customsCode: null,
    });
    expect(legalCompanySchema.parse({ ...parsed, exportCode: 'EXP-9' }).exportCode).toBe('EXP-9');
  });

  it('rejects a blank registered name', () => {
    const result = legalCompanySchema.safeParse({
      registeredName: '  ',
      registrationNo: 'PV-123',
      taxNo: 'VAT-123',
      registeredAddress: 'Main Branch',
    });
    expect(result.success).toBe(false);
  });

  it('copies the value for an issued document', () => {
    const legalCompany = company({ customsCode: 'CUS-1' });
    const capturedAt = new Date('2026-10-26T12:00:00.000Z');
    const snapshot = snapshotLegalCompany({
      source: 'branch',
      sourceId,
      legalCompany,
      capturedAt,
    });
    legalCompany.registeredName = 'Changed after issue';
    expect(snapshot).toEqual({
      source: 'branch',
      sourceId,
      capturedAt: '2026-10-26T12:00:00.000Z',
      legalCompany: {
        registeredName: 'Brightloom Textiles Ltd',
        registrationNo: 'PV-123',
        taxNo: 'VAT-123',
        registeredAddress: 'Main Branch\nIndia',
        exportCode: null,
        customsCode: 'CUS-1',
      },
    });
  });
});
