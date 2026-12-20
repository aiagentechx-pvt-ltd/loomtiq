import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { PageFrame } from './page-frame';

afterEach(() => {
  cleanup();
  document.head.querySelectorAll('style[data-spec]').forEach((style) => style.remove());
});

const focusCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../theme/focus.css'),
  'utf8',
);

const renderFrame = () =>
  render(
    <UiKitProvider colorScheme="light">
      <PageFrame
        crumbs={[]}
        titleKey="nav.masterData.organisation"
        subtitle="Two receipts wait at the gate."
      >
        <main>
          <p>Body</p>
        </main>
      </PageFrame>
    </UiKitProvider>,
  );

describe('PageFrame subtitle', () => {
  it('#795 TC1 keeps the subtitle inside a landmark, so axe finds no region violation', async () => {
    renderFrame();
    const results = await axe.run(document.body, {
      rules: { region: { enabled: true } },
      resultTypes: ['violations'],
    });
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  });

  it('#795 TC2 draws the subtitle as the paragraph right under the title, in the same style', () => {
    const style = document.createElement('style');
    style.dataset.spec = 'focus';
    style.textContent = focusCss;
    document.head.append(style);
    renderFrame();
    const subtitle = screen.getByText('Two receipts wait at the gate.');
    expect(subtitle.tagName).toBe('P');
    const title = screen.getByRole('heading', { level: 1 });
    expect(subtitle.closest('header')).toContainElement(title);
    expect(title.compareDocumentPosition(subtitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const computed = getComputedStyle(subtitle);
    expect(computed.fontSize).toBe('13px');
    expect(computed.color).toBe('var(--lq-text-secondary)');
  });
});
