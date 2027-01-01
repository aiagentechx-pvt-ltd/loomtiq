import { movementSummaryOf } from '../application/read-movement';
import type { MovementHeaderRow } from '../infra/movement-queries';

const userId = '0190a000-0000-7000-8000-000000000001';

const header: MovementHeaderRow = {
  movementId: '0190a000-0000-7000-8000-000000000002',
  movementType: 'receipt',
  postedAt: new Date('2026-11-01T08:00:00.000Z'),
  businessDate: '2026-11-01',
  postedById: userId,
  postedByName: 'Stored Name',
  reasonCode: null,
  note: null,
  sourceDocumentType: null,
  sourceDocumentId: null,
  sourceDocumentCode: null,
  reversalOf: null,
};

describe('who posted a movement', () => {
  it("#1830 TC8 shows the directory's name for the person who posted", () => {
    const names = new Map([[userId, 'Sample Clerk']]);

    expect(movementSummaryOf(header, 1, names).postedBy).toEqual({
      id: userId,
      name: 'Sample Clerk',
    });
  });

  it('#1830 TC9 keeps the stored name when the directory has none', () => {
    expect(movementSummaryOf(header, 1, new Map()).postedBy.name).toBe('Stored Name');
  });
});
