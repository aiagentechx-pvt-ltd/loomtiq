import { execSync } from 'node:child_process';

const peerModules = ['master-data', 'inventory', 'purchasing', 'quality', 'org', 'finance-core'];

describe('gate module boundary', () => {
  it('#114 TC1 imports no peer module in its server source', () => {
    const pattern = `@loomtiq/(${peerModules.join('|')})`;
    const output = execSync(
      `git grep -n -E "${pattern}" -- core/gate ':!core/gate/ui' ':!core/gate/tests' || true`,
      { encoding: 'utf8' },
    );
    expect(output.trim()).toBe('');
  });
});
