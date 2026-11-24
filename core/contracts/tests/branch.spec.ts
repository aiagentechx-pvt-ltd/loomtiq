import { snapshotLegalCompany } from '../src/legal-company';
import {
  createBranchSchema,
  branchAlreadyExists,
  branchCoordinatePair,
  branchLatitudeRange,
  branchLegalCompany,
  branchMoveSameCompany,
  updateBranchSchema,
} from '../src/branch';

const legal = {
  registeredName: 'Brightloom Textiles Ltd',
  registrationNo: 'PV-123',
  taxNo: 'VAT-123',
  registeredAddress: 'Main Branch',
};

const site = {
  name: 'Main Branch',
  address: 'Export Processing Zone',
  latitude: 7.17,
  longitude: 79.88,
  timeZone: 'Asia/Kolkata',
  ...legal,
};

describe('branch contract', () => {
  it('accepts one company and stores the code as typed', () => {
    const parsed = createBranchSchema.parse({
      code: 'Demo',
      companyId: '0199b2a0-7c31-7abc-8def-000000000010',
      ...site,
    });
    expect(parsed.code).toBe('Demo');
    expect(parsed.companyId).toBe('0199b2a0-7c31-7abc-8def-000000000010');
    expect(parsed.exportCode).toBeNull();
    expect(parsed.customsCode).toBeNull();
    expect(branchAlreadyExists).toBe('Already exists');
    expect(branchMoveSameCompany).toBe('Choose a different company.');
  });

  it('rejects a missing coordinate and a latitude outside the range', () => {
    const missing = createBranchSchema.safeParse({
      code: 'Demo',
      companyId: '0199b2a0-7c31-7abc-8def-000000000010',
      ...site,
      longitude: null,
    });
    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(missing.error.issues.some((issue) => issue.message === branchCoordinatePair)).toBe(
        true,
      );
    }
    const range = createBranchSchema.safeParse({
      code: 'Demo',
      companyId: '0199b2a0-7c31-7abc-8def-000000000010',
      ...site,
      latitude: 91,
      longitude: 10,
    });
    expect(range.success).toBe(false);
    if (!range.success) {
      expect(range.error.issues.some((issue) => issue.message === branchLatitudeRange)).toBe(true);
    }
  });

  it('keeps an issued snapshot after the master legal company would change', () => {
    const company = branchLegalCompany({ ...legal, exportCode: 'EXP-1' });
    const snapshot = snapshotLegalCompany({
      source: 'branch',
      sourceId: '0199b2a0-7c31-7abc-8def-000000000011',
      legalCompany: company,
      capturedAt: new Date('2026-10-26T12:00:00.000Z'),
    });
    const edited = updateBranchSchema.parse({
      ...site,
      registeredName: 'Northwind Foods Ltd',
      exportCode: 'EXP-1',
      version: 2,
    });
    expect(edited.registeredName).toBe('Northwind Foods Ltd');
    expect(snapshot.legalCompany.registeredName).toBe('Brightloom Textiles Ltd');
    expect(snapshot.source).toBe('branch');
    expect(snapshot.legalCompany.exportCode).toBe('EXP-1');
  });
});
