import { execSync } from 'node:child_process';

describe('inventory module boundary', () => {
  it('INV-T11 TC16 never imports @loomtiq/master-data', () => {
    const output = execSync('git grep -n "@loomtiq/master-data" -- core/inventory || true', {
      encoding: 'utf8',
    });
    expect(output.trim()).toBe('');
  });

  it('#1852 TC6 gives other modules nothing of its tables and queries, except the schema for the migrations', () => {
    const output = execSync('git grep -h "from \'./infra" -- index.ts', {
      encoding: 'utf8',
    });
    expect(output.trim()).toBe("export { inventory } from './infra';");
  });
});
