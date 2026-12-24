import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { composeStories } from '@storybook/react-vite';
import { KpiTile, KpiTiles } from '../components/kpi-tile';
import { SectionCard } from '../components/section-card';
import { Stack } from '../components/patterns';
import * as pageFrameStories from '../stories/PageFrame.stories';
import { UiKitProvider } from '../provider/ui-provider';
import { en } from '../i18n/en';
import { LayoutProvider } from './layout/layout-provider';
import { defaultLayout } from './layout/config';
import { PageFrame } from './page-frame';
import { ShellFrame } from './shell-frame';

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

describe('PageFrame body gap', () => {
  const addFocusCss = () => {
    const style = document.createElement('style');
    style.dataset.spec = 'focus';
    style.textContent = focusCss;
    document.head.append(style);
  };

  it('#832 TC1 lays two cards in the body out as a column with a 16px gap', () => {
    addFocusCss();
    const { container } = render(
      <UiKitProvider colorScheme="light">
        <PageFrame crumbs={[]} titleKey="nav.masterData.organisation">
          <SectionCard title="First">One</SectionCard>
          <SectionCard title="Second">Two</SectionCard>
        </PageFrame>
      </UiKitProvider>,
    );
    const body = container.querySelector<HTMLElement>('.lq-page-body');
    if (body === null) throw new Error('PageFrame drew no body.');
    expect(body.children).toHaveLength(2);
    const computed = getComputedStyle(body);
    expect(computed.display).toBe('flex');
    expect(computed.flexDirection).toBe('column');
    expect(computed.gap).toBe('16px');
  });

  it('#832 TC2 adds no outer gap around a Stack child', () => {
    addFocusCss();
    const { container } = render(
      <UiKitProvider colorScheme="light">
        <PageFrame crumbs={[]} titleKey="nav.masterData.organisation">
          <Stack>
            <KpiTiles>
              <KpiTile label="Open" value="1" />
            </KpiTiles>
            <SectionCard title="First">One</SectionCard>
          </Stack>
        </PageFrame>
      </UiKitProvider>,
    );
    const body = container.querySelector('.lq-page-body');
    expect(body?.children).toHaveLength(1);
  });

  it('#832 TC3 leaves axe with no violation on the story', async () => {
    const { SpacedBody } = composeStories(pageFrameStories);
    render(
      <UiKitProvider colorScheme="light">
        <main>
          <SpacedBody />
        </main>
      </UiKitProvider>,
    );
    const results = await axe.run(document.body, { resultTypes: ['violations'] });
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  });
});

describe('PageFrame breadcrumb', () => {
  it.each(['shell', 'page'] as const)(
    '#1369 TC10 stands in a bar of its own over the full width, with the page chrome in the %s',
    async (pageChrome) => {
      render(
        <LayoutProvider
          storage={{ getItem: () => null, setItem: () => undefined }}
          initialLayout={{ pageChrome }}
        >
          <ShellFrame
            config={{ ...defaultLayout, pageChrome }}
            navigation={[]}
            onNavigate={() => undefined}
            onConfigChange={() => undefined}
          >
            <PageFrame
              crumbs={[{ labelKey: 'nav.masterData' }, { labelKey: 'nav.masterData.organisation' }]}
              titleKey="nav.masterData.organisation"
            />
          </ShellFrame>
        </LayoutProvider>,
      );
      const bar = (await screen.findByText(en['nav.masterData'])).closest('.lq-breadcrumb');
      expect(bar).not.toBeNull();
      expect(bar).not.toContainElement(screen.getByRole('heading', { level: 1 }));
      const region = bar?.closest<HTMLElement>('[style*="--lq-page-inset-inline"]');
      const inset = region?.style.getPropertyValue('--lq-page-inset-inline');
      expect(inset).toMatch(/^[1-9]\d*px$/);
      expect(inset).toBe(region?.style.paddingLeft);
    },
  );
});
