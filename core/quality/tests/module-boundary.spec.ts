import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const peerModules = ['@loomtiq/purchasing', '@loomtiq/inventory', '@loomtiq/master-data'];
const sourceFolders = ['api', 'application', 'domain', 'infra'];

function sourceFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(path);
    }
    return path.endsWith('.ts') ? [path] : [];
  });
}

describe('quality module boundary', () => {
  it('QA-T02 TC9 imports no peer module', () => {
    const sources = [
      ...sourceFolders.flatMap((name) => sourceFiles(join(process.cwd(), name))),
      join(process.cwd(), 'index.ts'),
    ];
    for (const file of sources) {
      const text = readFileSync(file, 'utf8');
      for (const peer of peerModules) {
        expect(text, `${file} imports ${peer}`).not.toContain(peer);
      }
    }
  });
});
