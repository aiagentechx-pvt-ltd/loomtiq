import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import baseline from './stories-axe-baseline.json';

const axeFolder = dirname(fileURLToPath(import.meta.url));
const storiesFolder = join(axeFolder, '..');
const kitFolder = join(storiesFolder, '..');

const storiesFiles = readdirSync(kitFolder, { recursive: true, encoding: 'utf8' })
  .filter((path) => path.endsWith('.stories.tsx'))
  .map((path) => relative(storiesFolder, join(kitFolder, path)).replace('.stories.tsx', ''));

function specNameOf(file: string): string {
  return `${basename(file)}.axe.spec.ts`;
}

function storyKeysIn(file: string): string[] {
  const source = readFileSync(join(storiesFolder, `${file}.stories.tsx`), 'utf8');
  const title = /title:\s*'([^']+)'/.exec(source)?.[1];
  return [...source.matchAll(/^export const (\w+)/gm)].map(([, story]) => `${title}/${story}`);
}

describe('axe over every kit story', () => {
  it('#129 TC1 every stories file is checked by an axe spec of the same name', () => {
    const specs = readdirSync(axeFolder).filter((name) => name.endsWith('.axe.spec.ts'));
    expect(specs.sort()).toEqual(storiesFiles.map(specNameOf).sort());
    for (const file of storiesFiles) {
      const spec = readFileSync(join(axeFolder, specNameOf(file)), 'utf8');
      expect(spec).toContain(`from '../${file}.stories'`);
    }
  });

  it('#129 TC4 the baseline names only stories that exist', () => {
    const storyKeys = storiesFiles.flatMap(storyKeysIn);
    const unknownStories = Object.keys(baseline)
      .filter((key) => !storyKeys.includes(key))
      .map((key) => `${key} is not a story: remove it from stories-axe-baseline.json.`);
    expect(unknownStories).toEqual([]);
  });
});
