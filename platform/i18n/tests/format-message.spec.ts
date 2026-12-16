import { formatMessage } from '../src/translate';
import { describe, expect, it } from 'vitest';

describe('formatMessage', () => {
  it('F01a TC2 fills named placeholders and keeps unknown placeholders', () => {
    expect(formatMessage('Hello {name}', { name: 'Ada' })).toBe('Hello Ada');
    expect(formatMessage('Hello {name}', { other: 'Ada' })).toBe('Hello {name}');
  });
});
