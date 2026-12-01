import { execSync } from 'node:child_process';

const peerModules = ['master-data', 'inventory', 'quality', 'org', 'finance-core'];

describe('purchasing module boundary', () => {
  it('PUR-T03 TC7 imports no peer module in its server source', () => {
    const pattern = `@loomtiq/(${peerModules.join('|')})`;
    const output = execSync(
      `git grep -n -E "${pattern}" -- core/purchasing ':!core/purchasing/ui' ':!core/purchasing/tests' || true`,
      { encoding: 'utf8' },
    );
    expect(output.trim()).toBe('');
  });
});
