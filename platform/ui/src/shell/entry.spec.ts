import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const shellDir = dirname(fileURLToPath(import.meta.url));

function resolveImport(fromFile: string, spec: string): string | undefined {
  const base = join(dirname(fromFile), spec);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ];
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

function localImports(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const specs: string[] = [];
  for (const match of text.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
    const line = text.slice(0, match.index).split('\n').at(-1) ?? '';
    if (line.includes('import type') || line.trimStart().startsWith('export type')) {
      continue;
    }
    if (match[1]) {
      specs.push(match[1]);
    }
  }
  for (const match of text.matchAll(/import\s+['"](\.[^'"]+)['"]/g)) {
    if (match[1]) {
      specs.push(match[1]);
    }
  }
  return specs;
}

describe('shell entry', () => {
  it('does not load AG Grid', () => {
    const seen = new Set<string>();
    const pending = [join(shellDir, 'entry.ts')];
    const offenders: string[] = [];
    while (pending.length > 0) {
      const file = pending.pop();
      if (!file || seen.has(file)) {
        continue;
      }
      seen.add(file);
      const text = readFileSync(file, 'utf8');
      if (
        text.includes('ag-grid') ||
        text.includes('react-hook-form') ||
        text.includes('@loomtiq/ui/grid') ||
        text.includes('@loomtiq/ui/form')
      ) {
        offenders.push(file);
      }
      for (const spec of localImports(file)) {
        const next = resolveImport(file, spec);
        if (next) {
          pending.push(next);
        }
      }
    }
    expect(offenders).toEqual([]);
    expect(seen.size).toBeGreaterThan(3);
  });
});
