import { execSync, spawnSync } from 'node:child_process';

/** What `git grep` exits with when nothing matches. A search that fails exits higher. */
const NOTHING_FOUND = 1;

describe('inventory module boundary', () => {
  it('INV-T11 TC16, #1872 TC1 never imports @loomtiq/master-data', () => {
    // The paths count from core/inventory, where the tests run. This file and AGENTS.md name the package.
    const search = spawnSync(
      'git',
      ['grep', '-n', '--untracked', '@loomtiq/master-data', '--', '.', ':!tests', ':!*.md'],
      { encoding: 'utf8' },
    );
    expect(search.stderr).toBe('');
    expect(search.stdout).toBe('');
    expect(search.status).toBe(NOTHING_FOUND);
  });

  it('#1852 TC6 gives other modules nothing of its tables and queries, except the schema for the migrations', () => {
    const output = execSync('git grep -h "from \'./infra" -- index.ts', {
      encoding: 'utf8',
    });
    expect(output.trim()).toBe("export { inventory } from './infra';");
  });
});
