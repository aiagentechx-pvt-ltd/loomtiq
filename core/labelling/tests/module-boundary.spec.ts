import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const peerModules = [
  'master-data',
  'inventory',
  'purchasing',
  'quality',
  'org',
  'finance-core',
  'gate',
  'shipping',
];
const peerImport = new RegExp(`@loomtiq/(${peerModules.join('|')})`);
const serverFolders = ['api', 'application', 'domain', 'infra'].filter((folder) =>
  existsSync(join(process.cwd(), folder)),
);

function sourceFilesIn(folder: string): string[] {
  return readdirSync(join(process.cwd(), folder), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => join(process.cwd(), folder, file));
}

describe('labelling module boundary', () => {
  it('PRT-04 imports no peer module in its server source', () => {
    const files = [...serverFolders.flatMap(sourceFilesIn), join(process.cwd(), 'index.ts')];
    const importing = files.filter((file) => peerImport.test(readFileSync(file, 'utf8')));
    expect(files.length).toBeGreaterThan(3);
    expect(importing).toEqual([]);
  });
});
