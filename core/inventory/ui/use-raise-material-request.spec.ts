import { describe, expect, it } from 'vitest';
import { translate } from '@loomtiq/ui/shell';
import { describeIssue } from './use-raise-material-request';

describe('where a raise problem shows', () => {
  it('INS-T04 TC2 shows too many lines at the lines, naming the most a request holds', () => {
    expect(describeIssue({ path: ['lines'], code: 'too_big' }, translate)).toEqual([
      'lines',
      'A request has at most 500 lines.',
    ]);
  });

  it('INS-T04 TC2 shows the duplicate rule and no lines at the lines', () => {
    expect(describeIssue({ path: ['lines'], code: 'custom' }, translate)?.[0]).toBe('lines');
    expect(describeIssue({ path: ['lines'], code: 'too_small' }, translate)).toEqual([
      'lines',
      'Add at least one line.',
    ]);
  });

  it('INS-T04 TC2 hands back a problem no field shows, so the screen can say so', () => {
    expect(describeIssue({ path: ['businessDate'], code: 'invalid_format' }, translate)).toBeNull();
    expect(
      describeIssue({ path: ['lines', 0, 'variantId'], code: 'invalid_type' }, translate),
    ).toBeNull();
  });
});
