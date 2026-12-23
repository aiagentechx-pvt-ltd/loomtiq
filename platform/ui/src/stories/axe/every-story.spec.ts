import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import baseline from './stories-axe-baseline.json';

const axeFolder = dirname(fileURLToPath(import.meta.url));
const storiesFolder = join(axeFolder, '..');

const storiesFiles = readdirSync(storiesFolder)
  .filter((name) => name.endsWith('.stories.tsx'))
  .map((name) => name.replace('.stories.tsx', ''));

function storyKeysIn(file: string): string[] {
  const source = readFileSync(join(storiesFolder, `${file}.stories.tsx`), 'utf8');
  const title = /title:\s*'([^']+)'/.exec(source)?.[1];
  return [...source.matchAll(/^export const (\w+)/gm)].map(([, story]) => `${title}/${story}`);
}

describe('axe over every kit story', () => {
  it('#129 TC1 every stories file is checked by an axe spec of the same name', () => {
    const specs = readdirSync(axeFolder).filter((name) => name.endsWith('.axe.spec.ts'));
    expect(specs.sort()).toEqual(storiesFiles.map((file) => `${file}.axe.spec.ts`).sort());
    for (const file of storiesFiles) {
      const spec = readFileSync(join(axeFolder, `${file}.axe.spec.ts`), 'utf8');
      expect(spec).toContain(`from '../${file}.stories'`);
    }
  });

  it('#129 TC4 the baseline names only stories that exist', () => {
    const storyKeys = storiesFiles.flatMap(storyKeysIn);
    expect(Object.keys(baseline).filter((key) => !storyKeys.includes(key))).toEqual([]);
  });
});
