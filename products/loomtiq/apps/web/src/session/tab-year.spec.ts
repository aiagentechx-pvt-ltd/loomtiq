import { afterEach, describe, expect, it } from 'vitest';
import { clearTabBranch } from './tab-branch';
import { clearTabYear, readTabYear, writeTabYear } from './tab-year';

afterEach(() => sessionStorage.clear());

describe('the tab year', () => {
  it('keeps the year and whether it was open, per tab', () => {
    expect(readTabYear()).toBeNull();
    writeTabYear({ id: 'fy27', open: true });
    expect(readTabYear()).toEqual({ id: 'fy27', open: true });
    clearTabYear();
    expect(readTabYear()).toBeNull();
  });

  it('ignores a stored value that is not a held year', () => {
    sessionStorage.setItem('loomtiq.tab.year', '"fy27"');
    expect(readTabYear()).toBeNull();
    sessionStorage.setItem('loomtiq.tab.year', '{');
    expect(readTabYear()).toBeNull();
  });

  it('goes wherever the tab branch goes', () => {
    writeTabYear({ id: 'fy27', open: true });
    clearTabBranch();
    expect(readTabYear()).toBeNull();
  });

  it('works without storage', () => {
    writeTabYear({ id: 'fy27', open: true }, null);
    expect(readTabYear(null)).toBeNull();
  });
});
