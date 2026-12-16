import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fontFamily } from '@loomtiq/tokens';
import { ScriptSamples } from './script-samples';

const providerSource = readFileSync(join(__dirname, '../provider/ui-provider.tsx'), 'utf8');
const focusCss = readFileSync(join(__dirname, '../theme/focus.css'), 'utf8');
const designMd = readFileSync(join(__dirname, '../../DESIGN.md'), 'utf8');

const notoPackages = ['sinhala', 'tamil', 'bengali', 'devanagari'].map(
  (script) => `@fontsource-variable/noto-sans-${script}/wght.css`,
);

afterEach(cleanup);

describe('script fonts', () => {
  it('#556 TC1 the provider imports the variable stylesheet of each Noto family', () => {
    for (const stylesheet of notoPackages) {
      expect(providerSource).toContain(`import '${stylesheet}';`);
    }
  });

  it('#556 TC1 Latin stays Nunito and the four scripts fall through to Noto after it', () => {
    const families = fontFamily.split(', ');
    expect(families.slice(0, 2)).toEqual(['"Nunito Variable"', '"Nunito"']);
    expect(families.slice(2, 6)).toEqual([
      '"Noto Sans Sinhala Variable"',
      '"Noto Sans Tamil Variable"',
      '"Noto Sans Bengali Variable"',
      '"Noto Sans Devanagari Variable"',
    ]);
  });

  it('#556 TC1 DESIGN.md says a script font loads only when a page shows that script', () => {
    const typeSection = designMd.slice(
      designMd.indexOf('## Typography'),
      designMd.indexOf('## Space and shape'),
    );
    expect(typeSection).toMatch(/unicode-range/);
    expect(typeSection).toMatch(/only when a page shows that script/);
  });

  it('#556 TC2 the story text of every script sits in the kit truncation class', () => {
    const { container } = render(<ScriptSamples />);
    const cells = container.querySelectorAll('td .lq-truncate');
    expect(cells).toHaveLength(4);
    for (const cell of cells) {
      expect(cell.textContent?.length).toBeGreaterThan(0);
    }
  });

  it('#556 TC2 the truncation class cuts with an ellipsis and keeps a tall line height', () => {
    const rule = focusCss.match(/\.lq-truncate\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/text-overflow:\s*ellipsis/);
    expect(rule).toMatch(/white-space:\s*nowrap/);
    expect(rule).toMatch(/overflow:\s*hidden/);
    expect(Number(rule.match(/line-height:\s*([\d.]+)/)?.[1])).toBeGreaterThanOrEqual(1.6);
  });
});
