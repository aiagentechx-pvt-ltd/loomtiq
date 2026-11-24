import {
  createOrganisationSchema,
  organisationAlreadyExists,
  organisationSchema,
  updateOrganisationSchema,
} from '../src/organisation';

describe('organisation commands', () => {
  it('trims code and name and rejects a blank code', () => {
    expect(createOrganisationSchema.parse({ code: '  NW  ', name: '  Northwind  ' })).toEqual({
      code: 'NW',
      name: 'Northwind',
    });
    const blank = createOrganisationSchema.safeParse({ code: '   ', name: 'Northwind' });
    expect(blank.success).toBe(false);
  });

  it('keeps code off the update body', () => {
    const parsed = updateOrganisationSchema.parse({
      name: 'Northwind Foods',
      version: 2,
      code: 'OTHER',
    });
    expect(parsed).toEqual({ name: 'Northwind Foods', version: 2 });
    expect('code' in parsed).toBe(false);
  });

  it('uses the shared already-exists sentence', () => {
    expect(organisationAlreadyExists).toBe('Already exists');
    const record = organisationSchema.parse({
      id: '0199b2a0-7c31-7000-8000-000000000001',
      code: 'NW',
      name: 'Northwind',
      version: 1,
      createdAt: '2026-10-26T03:44:00.000Z',
      createdBy: 'dev@example.com',
      updatedAt: '2026-10-26T03:44:00.000Z',
      updatedBy: 'dev@example.com',
    });
    expect(record.code).toBe('NW');
  });
});
