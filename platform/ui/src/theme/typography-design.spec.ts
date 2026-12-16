import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const designMd = readFileSync(join(__dirname, '../../DESIGN.md'), 'utf8');

describe('typography design', () => {
  it('#559 TC3 DESIGN.md names each Nunito weight role and leaves 500 out', () => {
    const typeSection = designMd.slice(
      designMd.indexOf('## Typography'),
      designMd.indexOf('## Space and shape'),
    );
    expect(typeSection).toMatch(/Weights are 400, 600, 700, 800 and 900/);
    expect(typeSection).toMatch(/There is no 500/);
    expect(typeSection).not.toMatch(/,\s*500\s*[,)]/);
    expect(typeSection).not.toMatch(/-\s*500\s*:/);
    expect(typeSection).toMatch(/\b400:/);
    expect(typeSection).toMatch(/--lq-font-weight-label/);
    expect(typeSection).toMatch(/--lq-font-weight-emphasis/);
    expect(typeSection).toMatch(/--lq-font-weight-heading/);
    expect(typeSection).toMatch(/--lq-font-weight-figure/);
  });
});
