import { execSync } from 'node:child_process';

describe('inventory module boundary', () => {
  it('INV-T11 TC16 never imports @loomtiq/master-data', () => {
    const output = execSync('git grep -n "@loomtiq/master-data" -- core/inventory || true', {
      encoding: 'utf8',
    });
    expect(output.trim()).toBe('');
  });
});
