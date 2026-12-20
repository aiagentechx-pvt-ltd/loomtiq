import { workingContextSchema } from '../src/working-context';

const context = {
  company: null,
  division: null,
  branch: null,
  financialYear: null,
  employee: { code: '104382', name: 'Priya Nair' },
  lastSignInAt: null,
};

describe('working context business date', () => {
  it('CON-FA01 TC1 accepts the branch business date', () => {
    const parsed = workingContextSchema.parse({ ...context, businessDate: '2026-12-21' });

    expect(parsed.businessDate).toBe('2026-12-21');
  });

  it('CON-FA01 TC2 refuses a date that is not YYYY-MM-DD', () => {
    const parsed = workingContextSchema.safeParse({ ...context, businessDate: '21/12/2026' });

    expect(parsed.success).toBe(false);
  });

  it('CON-FA01 TC3 still accepts a context without the field', () => {
    expect(workingContextSchema.safeParse(context).success).toBe(true);
  });
});
