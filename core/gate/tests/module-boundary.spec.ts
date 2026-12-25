import { spawnSync } from 'node:child_process';

const peerModules = ['master-data', 'inventory', 'purchasing', 'quality', 'org'];

/** What `git grep` exits with when nothing matches. A search that fails exits higher. */
const NOTHING_FOUND = 1;

describe('gate module boundary', () => {
  it('#114 TC1, #1878 TC1 imports no peer module in its server source', () => {
    const pattern = `@loomtiq/(${peerModules.join('|')})`;
    // The paths count from core/gate, where the tests run. AGENTS.md names a peer module.
    const search = spawnSync(
      'git',
      ['grep', '-n', '--untracked', '-E', pattern, '--', '.', ':!ui', ':!tests', ':!*.md'],
      { encoding: 'utf8' },
    );
    expect(search.stderr).toBe('');
    expect(search.stdout).toBe('');
    expect(search.status).toBe(NOTHING_FOUND);
  });
});
