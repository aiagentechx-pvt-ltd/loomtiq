import { readBranchNames, type BranchNameRecord } from '@loomtiq/org';
import type { BusinessDateCaller } from '@loomtiq/access';
import { createDatabase, createPool } from '@loomtiq/db';
import { orgBranchNameList } from './branch-context';

vi.mock('@loomtiq/org', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/org')>()),
  readBranchNames: vi.fn(),
}));

const read = vi.mocked(readBranchNames);

const caller: BusinessDateCaller = {
  // A pool connects only when used, and the mocked read never uses it.
  db: createDatabase(createPool('postgres://localhost:1/none', 1)),
  auth: { tenantId: 'tenant_a', userId: 'user_a', assignment: { level: 'corporate' } },
  resolver: { resolve: () => Promise.reject(new Error('not used')) },
};

const records: BranchNameRecord[] = [
  {
    id: 'branch_a',
    code: 'BR-A',
    name: 'Branch A',
    active: true,
    division: { id: 'division_a', name: 'Division A' },
  },
  { id: 'branch_b', code: 'BR-B', name: 'Branch B', active: false, division: null },
];

describe('orgBranchNameList', () => {
  it('PERF-F03 TC1 gives access each branch as org read it, in one read', async () => {
    read.mockResolvedValue(records);
    const now = () => new Date('2026-12-19T10:00:00Z');

    const names = await orgBranchNameList(now)(caller, ['branch_a', 'branch_b']);

    expect(names).toEqual(records);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(caller, ['branch_a', 'branch_b'], now);
  });
});
