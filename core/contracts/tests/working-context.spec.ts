import { workingContextSchema } from '../src/working-context';

const context = {
  company: null,
  division: null,
  branch: null,
  employee: { code: '104382', name: 'Priya Nair' },
  lastSignInAt: null,
};

describe('working context business date', () => {
  it('CON-FA01 TC1 accepts the branch business date', () => {
    const parsed = workingContextSchema.parse({
      ...context,
      company: { id: 'company-1', code: 'C01', name: 'Main company' },
      branch: { id: 'branch-1', code: 'B01', name: 'Main branch' },
      businessDate: '2026-12-21',
    });

    expect(parsed.businessDate).toBe('2026-12-21');
  });

  it('CON-FA01 TC2 refuses a date that is not YYYY-MM-DD', () => {
    const parsed = workingContextSchema.safeParse({ ...context, businessDate: '21/12/2026' });

    expect(parsed.success).toBe(false);
  });

  it('CON-FA01 TC3 still accepts a context without the field', () => {
    expect(workingContextSchema.safeParse(context).success).toBe(true);
  });

  it('accepts a null business date for a user whose scope reaches no branch', () => {
    expect(workingContextSchema.safeParse({ ...context, businessDate: null }).success).toBe(true);
  });
});

describe('working context time zone', () => {
  it.each(['Asia/Dhaka', null])('#1042 accepts %s as the time zone of the branch', (timeZone) => {
    expect(workingContextSchema.parse({ ...context, timeZone }).timeZone).toBe(timeZone);
  });

  it('#1042 still accepts a context without a time zone', () => {
    expect(workingContextSchema.safeParse(context).success).toBe(true);
  });
});
