import { describe, expect, it } from 'vitest';
import { memoryPage } from './memory-page';

const rows = ['a', 'b', 'c', 'd', 'e'];

describe('memoryPage', () => {
  it('UI-T01 TC1 returns the first slice and the offset of the next row as the token', () => {
    expect(memoryPage(rows, undefined, 2)).toEqual({ rows: ['a', 'b'], nextPageToken: '2' });
  });

  it('UI-T01 TC1 returns the last slice with no next token', () => {
    expect(memoryPage(rows, '4', 2)).toEqual({ rows: ['e'], nextPageToken: null });
  });

  it('UI-T01 TC1 names a bad token in the error', () => {
    expect(() => memoryPage(rows, 'abc', 2)).toThrow('"abc"');
  });
});
