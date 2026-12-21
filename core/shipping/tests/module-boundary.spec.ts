import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const peerModules = [
  'master-data',
  'inventory',
  'purchasing',
  'quality',
  'org',
  'finance-core',
  'gate',
];
const peerImport = new RegExp(`@loomtiq/(${peerModules.join('|')})`);
const serverFolders = ['api', 'application', 'domain', 'infra'];

function sourceFilesIn(folder: string): string[] {
  return readdirSync(join(process.cwd(), folder), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => join(process.cwd(), folder, file));
}

describe('shipping module boundary', () => {
  it('FGD-T05 TC1 imports no peer module in its server source', () => {
    const files = [...serverFolders.flatMap(sourceFilesIn), join(process.cwd(), 'index.ts')];
    const importing = files.filter((file) => peerImport.test(readFileSync(file, 'utf8')));
    expect(files.length).toBeGreaterThan(5);
    expect(importing).toEqual([]);
  });
});
