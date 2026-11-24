import { createOrganisationSchema } from '@loomtiq/contracts';
import { writeFailureSchema } from '@loomtiq/write/envelope';

describe('shared write schemas', () => {
  it('parses an organisation command and a write failure in the web app', () => {
    expect(createOrganisationSchema.parse({ code: 'NW', name: 'Northwind' })).toEqual({
      code: 'NW',
      name: 'Northwind',
    });
    expect(
      writeFailureSchema.parse({
        code: 'WRITE-001',
        message: 'The request is not valid.',
        fields: [{ field: 'title', message: 'Title is required.' }],
      }).fields?.[0]?.field,
    ).toBe('title');
  });
});
