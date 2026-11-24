import { describe, expect, it } from 'vitest';
import { lqColumnTypes } from './column-types';

describe('lqColumnTypes', () => {
  it('draws a code column like Code: the kit class, no monospace font', () => {
    const code = lqColumnTypes('Asia/Kolkata').code;
    expect(code.cellClass).toBe('lq-code');
    expect(code.cellStyle).toBeUndefined();
  });
});
