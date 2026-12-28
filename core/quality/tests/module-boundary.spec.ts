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

  it('#2043 TC9 picks samples without the clock, an unseeded draw or another module', () => {
    const allowedImports = ['@loomtiq/contracts', '@loomtiq/decimal', 'zod'];
    for (const file of sourceFiles(join(process.cwd(), 'domain', 'sampling'))) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/Math\.random|\bDate\b/);
      const imported = [...text.matchAll(/from '([^']+)'/g)].map(([, source]) => source);
      const foreign = imported.filter(
        (source) => !source?.startsWith('.') && !allowedImports.includes(source ?? ''),
      );
      expect(foreign, file).toEqual([]);
    }
  });
});
