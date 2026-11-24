import { setBranchTimeZoneSchema } from '../src/org-commands';
import { ianaTimeZoneSchema } from '../src/time-zone';

describe('IANA branch time zone', () => {
  it('accepts Asia/Kolkata and Asia/Dhaka', () => {
    expect(ianaTimeZoneSchema.parse('Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(ianaTimeZoneSchema.parse(' Asia/Dhaka ')).toBe('Asia/Dhaka');
  });

  it('stores the tzdb spelling for a legacy alias and for the modern name', () => {
    expect(ianaTimeZoneSchema.parse('Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(ianaTimeZoneSchema.parse('Asia/Calcutta')).toBe('Asia/Kolkata');
    expect(ianaTimeZoneSchema.parse('Asia/Saigon')).toBe('Asia/Ho_Chi_Minh');
    expect(ianaTimeZoneSchema.parse('Asia/Ho_Chi_Minh')).toBe('Asia/Ho_Chi_Minh');
  });

  it('rejects fixed offsets and Etc/* zones', () => {
    for (const value of ['+06:00', '+5:30', 'UTC+5:30', 'UTC+05:30', 'GMT+6', 'GMT+06:00']) {
      const parsed = ianaTimeZoneSchema.safeParse(value);
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues[0]?.message).toContain('Fixed offsets are not accepted');
      }
    }
    for (const value of ['Etc/GMT-6', 'Etc/GMT+6', 'Etc/UTC']) {
      const parsed = ianaTimeZoneSchema.safeParse(value);
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues[0]?.message).toContain('Etc/* zones are not accepted');
      }
    }
  });

  it('rejects UTC, abbreviations, and unknown names', () => {
    for (const value of ['UTC', 'EST', 'Foo/Bar', 'Asia/Dacca', '']) {
      expect(ianaTimeZoneSchema.safeParse(value).success).toBe(false);
    }
  });

  it('parses a branch time-zone write', () => {
    expect(setBranchTimeZoneSchema.parse({ version: 3, timeZone: 'Asia/Kolkata' })).toEqual({
      version: 3,
      timeZone: 'Asia/Kolkata',
    });
    const rejected = setBranchTimeZoneSchema.safeParse({ version: 1, timeZone: '+06:00' });
    expect(rejected.success).toBe(false);
  });
});
