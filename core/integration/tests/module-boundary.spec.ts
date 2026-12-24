import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const coreFolder = join(process.cwd(), '..');
const peerModules = readdirSync(coreFolder, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !['contracts', 'integration'].includes(entry.name))
  .map((entry) => entry.name);
/** A peer module, or an adapter: adapters are named `integration-<system>`. */
const forbiddenImport = new RegExp(`@loomtiq/(${peerModules.join('|')}|integration-)`);
const notServerSource = /^(dist|node_modules|tests|ui)\//;

describe('integration module boundary', () => {
  it('#491 imports no peer module and no adapter in its server source', () => {
    const files = readdirSync(process.cwd(), { recursive: true, encoding: 'utf8' }).filter(
      (file) => file.endsWith('.ts') && !notServerSource.test(file),
    );
    const importing = files.filter((file) =>
      forbiddenImport.test(readFileSync(join(process.cwd(), file), 'utf8')),
    );
    expect(peerModules).toContain('inventory');
    expect(files).toContain('index.ts');
    expect(importing).toEqual([]);
  });
});
