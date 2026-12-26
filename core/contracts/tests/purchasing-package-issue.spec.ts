import { flagPackageIssueSchema, packageIssueSchema } from '../src/purchasing-package-issue';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const photoIds = Array.from(
  { length: 6 },
  (_, index) => `0199b2a0-7c31-7abc-8def-00000000010${index}`,
);
const fivePhotoIds = photoIds.slice(0, 5);

const flag = {
  commandId: id,
  goodsReceiptId: id,
  packageId: id,
  reasonCode: 'damaged',
  photoFileIds: fivePhotoIds,
};

const issuePaths = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join('.')) ?? [];

describe('package issue contract', () => {
  it('#1745 TC1 needs a command id', () => {
    const { commandId: _commandId, ...withoutCommandId } = flag;

    expect(issuePaths(flagPackageIssueSchema.safeParse(withoutCommandId))).toEqual(['commandId']);
  });

  it('#1745 TC2 accepts five photos', () => {
    expect(flagPackageIssueSchema.parse(flag)).toEqual(flag);
  });

  it('#1745 TC2 needs no photo', () => {
    const { photoFileIds: _photoFileIds, ...withoutPhotos } = flag;

    expect(flagPackageIssueSchema.parse(withoutPhotos).photoFileIds).toEqual([]);
  });

  it.each([
    ['six photos', photoIds, 'A package issue takes at most 5 photos.'],
    ['the same photo twice', [id, id], 'Each photo can be attached once per package issue.'],
  ])('#1745 TC3 refuses too many or repeated photos: %s', (_name, photoFileIds, message) => {
    const refused = flagPackageIssueSchema.safeParse({ ...flag, photoFileIds });

    expect(issuePaths(refused)).toEqual(['photoFileIds']);
    expect(refused.error?.issues[0]?.message).toBe(message);
  });

  it('#1745 describes a stored package issue with its reason, its photos and who flagged it', () => {
    const stored = {
      issueId: id,
      packageId: id,
      packageCode: 'PKG-000001',
      packageLabel: 'C-1',
      reason: { code: 'damaged', label: 'Damaged' },
      photoFileIds: fivePhotoIds,
      flaggedAt: '2026-12-25T08:00:00.000Z',
      flaggedBy: { id, name: 'Receiver' },
    };

    expect(packageIssueSchema.parse(stored)).toEqual(stored);
  });
});
