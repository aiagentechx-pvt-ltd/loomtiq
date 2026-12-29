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

  it('#1001 TC7 sends the chosen standard code, and none for All', () => {
    expect(columnQuery('ready', noWorklistFilters, undefined)).not.toHaveProperty('standardCode');
    expect(
      columnQuery('ready', { ...noWorklistFilters, standardCode: 'standard_a' }, undefined),
    ).toMatchObject({ standardCode: 'standard_a' });
  });

  it('#1821 TC3 sends mine for My work, and leaves it out for Team', () => {
    expect(columnQuery('ready', noWorklistFilters, undefined)).not.toHaveProperty('mine');
    expect(columnQuery('ready', { ...noWorklistFilters, mine: true }, undefined)).toMatchObject({
      mine: true,
    });
  });

  it('counts a chosen kind as a filter, and the cleared values as none', () => {
    expect(hasFilter({ ...noWorklistFilters, kind: 'retest' })).toBe(true);
    expect(hasFilter({ ...noWorklistFilters, standardCode: 'standard_a' })).toBe(true);
    expect(hasFilter(noWorklistFilters)).toBe(false);
  });
});
