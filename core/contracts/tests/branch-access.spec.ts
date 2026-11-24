import { describe, expect, it } from 'vitest';
import {
  authorisedBranchSchema,
  branchAccessSchema,
  createBranchAccessRequestSchema,
} from '../src';

function messages(input: unknown): string[] {
  const parsed = createBranchAccessRequestSchema.safeParse(input);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
}

describe('createBranchAccessRequestSchema', () => {
  it('trims the branch and keeps an empty note as null', () => {
    expect(
      createBranchAccessRequestSchema.parse({ branchText: '  Riverside plant ', note: '  ' }),
    ).toEqual({
      branchText: 'Riverside plant',
      note: null,
    });
    expect(createBranchAccessRequestSchema.parse({ branchText: '1001' })).toEqual({
      branchText: '1001',
      note: null,
    });
  });

  it('asks for the branch when it is missing or blank', () => {
    expect(messages({})).toEqual(['access.branchAccess.error.branchRequired']);
    expect(messages({ branchText: '   ' })).toEqual(['access.branchAccess.error.branchRequired']);
  });

  it('refuses a branch over 100 characters and a note over 500', () => {
    expect(messages({ branchText: 'x'.repeat(101) })).toEqual([
      'access.branchAccess.error.branchTooLong',
    ]);
    expect(messages({ branchText: 'Riverside', note: 'x'.repeat(501) })).toEqual([
      'access.branchAccess.error.noteTooLong',
    ]);
  });
});

describe('branchAccessSchema', () => {
  it('reads a withdrawn state', () => {
    const parsed = branchAccessSchema.parse({
      state: 'withdrawn',
      lostBranch: { id: '019e0000-0000-7000-8000-000000000001', code: '1001', name: 'Riverside plant' },
      request: null,
    });
    expect(parsed.state).toBe('withdrawn');
  });

  it('requires the division on an authorised branch, null when there is none', () => {
    const row = {
      id: '019e0000-0000-7000-8000-000000000001',
      code: '1001',
      name: 'Riverside',
      isDefault: false,
    };
    expect(authorisedBranchSchema.safeParse(row).success).toBe(false);
    expect(authorisedBranchSchema.safeParse({ ...row, division: null }).success).toBe(true);
  });
});
