import { worklistSummaryMessages, worklistSummarySchema } from '../src/quality-worklist-summary';

const oldestOverdue = {
  requestId: '0199b2a0-7c31-7abc-8def-000000000010',
  number: 'IR-1',
  dueDate: '2026-12-23',
};
const summary = {
  dueToday: 11,
  overdue: 3,
  oldestOverdue,
  awaitingDecision: 4,
  turnaround: { medianMinutes: 1260, windowDays: 30 },
};

describe('the figures above the worklist', () => {
  it('#1758 TC3 reads a summary', () => {
    expect(worklistSummarySchema.parse(summary)).toEqual(summary);
  });

  it('#1758 TC3 has no turnaround without a decision', () => {
    const quiet = {
      dueToday: 0,
      overdue: 0,
      oldestOverdue: null,
      awaitingDecision: 0,
      turnaround: { medianMinutes: null, windowDays: 30 },
    };
    expect(worklistSummarySchema.parse(quiet).turnaround.medianMinutes).toBeNull();
  });

  it.each([
    { fault: 'names none of three overdue requests', wrong: { oldestOverdue: null } },
    { fault: 'names one when none is overdue', wrong: { overdue: 0 } },
  ])('#1758 TC3 refuses a summary that $fault', ({ wrong }) => {
    const { error } = worklistSummarySchema.safeParse({ ...summary, ...wrong });
    expect(error?.issues.map(({ path, message }) => ({ path, message }))).toEqual([
      { path: ['oldestOverdue'], message: worklistSummaryMessages.oldestOverdue },
    ]);
  });
});
