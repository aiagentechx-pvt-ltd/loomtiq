import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const sourceRoot = __dirname;
const thisSpec = join(sourceRoot, 'neutral-words.spec.ts');

// Rule 8 in AGENTS.md: the kit names no industry. 'paint' is left out on purpose: it is the
// rendering verb ("paints the row"), not an industry sample.
const industryWords =
  /\b(apparel|fabrics?|garments?|shades?|dye|dyes|rolls?|cones?|yarns?|textiles?|erp)\b/i;

// Specs that assert the product never says 'ERP' have to name it, so only these files may.
const filesMayNameErp = new Set(['i18n/catalog.spec.ts', 'shell/sign-in-page.spec.tsx']);

function sampleFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return sampleFiles(path);
    return /\.(spec\.tsx?|stories\.tsx)$/.test(entry.name) && path !== thisSpec ? [path] : [];
  });
}

function industryWordHits(path: string): string[] {
  const shortPath = relative(sourceRoot, path).split(sep).join('/');
  return readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line, index) => {
      const word = line.match(industryWords)?.[0];
      if (!word) return [];
      if (word.toLowerCase() === 'erp' && filesMayNameErp.has(shortPath)) return [];
      return [`platform/ui/src/${shortPath}:${index + 1} uses "${word}"`];
    });
}

describe('kit stories and specs use neutral sample words', () => {
  it('#699 TC1 names no industry word in any story or spec', () => {
    expect(sampleFiles(sourceRoot).flatMap(industryWordHits)).toEqual([]);
  });
});
