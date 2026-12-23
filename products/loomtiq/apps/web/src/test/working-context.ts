import type { WorkingContext } from '@loomtiq/contracts';

/** What `GET /auth/context` answers for a branch in UTC. A screen waits for it before it draws. */
export const utcWorkingContext: WorkingContext = {
  company: null,
  division: null,
  branch: { id: 'branch-a', code: 'BR-A', name: 'Main Branch' },
  employee: { code: 'EMP-0001', name: 'Sam Lee' },
  lastSignInAt: null,
  businessDate: '2026-12-01',
  timeZone: 'UTC',
};
