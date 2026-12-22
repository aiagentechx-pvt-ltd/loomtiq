import { describe, expect, it } from 'vitest';
import { columnQuery, hasFilter } from './worklist-query';
import { noWorklistFilters } from './worklist-filters';

describe('worklist query', () => {
  it('INS-U2 TC1 sends no kind for All, retest for Retest, and the trimmed search', () => {
    expect(columnQuery('ready', noWorklistFilters, undefined)).not.toHaveProperty('kind');
    expect(columnQuery('ready', { ...noWorklistFilters, kind: 'retest' }, undefined)).toMatchObject(
      { kind: 'retest' },
    );
    expect(
      columnQuery('ready', { ...noWorklistFilters, search: '  LOT-7 ' }, undefined),
    ).toMatchObject({ search: 'LOT-7' });
  });

  it('counts a chosen kind as a filter, and the cleared values as none', () => {
    expect(hasFilter({ ...noWorklistFilters, kind: 'retest' })).toBe(true);
    expect(hasFilter(noWorklistFilters)).toBe(false);
  });
});
