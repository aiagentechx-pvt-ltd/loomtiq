import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import type { NavGroup } from '../shell/nav-types';
import { PageFrame } from '../shell/page-frame';
import { AppShell } from '../shell/shell';
import { installViewport } from '../test/viewport';
import { FactList } from './fact-list';
import { InlineAlert } from './feedback';
import { PrintDocument } from './print-document';

afterEach(cleanup);

describe('PrintDocument', () => {
  it('RCV-K02 TC1 puts the children in an article with the print class and the given name', () => {
    render(
      <UiKitProvider colorScheme="light">
        <PrintDocument ariaLabel="Gate pass GP-00001">
          <p>ER-00001</p>
        </PrintDocument>
      </UiKitProvider>,
    );

    const document = screen.getByRole('article', { name: 'Gate pass GP-00001' });
    expect(document).toHaveClass('lq-print-document');
    expect(document).toContainElement(screen.getByText('ER-00001'));
  });

  it('FGD-PARITY TC9 a full-width document adds the class that lifts the A4 cap, and the default does not', () => {
    render(
      <UiKitProvider colorScheme="light">
        <PrintDocument ariaLabel="Full pass" width="full">
          <p>GP-00001</p>
        </PrintDocument>
        <PrintDocument ariaLabel="A4 pass">
          <p>GP-00002</p>
        </PrintDocument>
      </UiKitProvider>,
    );

    expect(screen.getByRole('article', { name: 'Full pass' })).toHaveClass(
      'lq-print-document',
      'lq-print-document-full',
    );
    expect(screen.getByRole('article', { name: 'A4 pass' })).not.toHaveClass(
      'lq-print-document-full',
    );
  });
});

const focusCss = readFileSync(join(__dirname, '../theme/focus.css'), 'utf8');

const navigation: NavGroup[] = [
  {
    key: 'inventory',
    labelKey: 'nav.inventory',
    links: [{ key: 'dispatches', labelKey: 'shipping.title' }],
  },
];

/** The kit's `@media print` rules as plain rules, because jsdom always draws for a screen. */
function printRules(): string {
  return [...focusCss.matchAll(/^@media print \{\n([\s\S]*?)^\}/gm)]
    .map(([, rules]) => rules)
    .join('\n');
}

/** A page of the app as the printer sees it, with a button beside the printed part. */
function renderPrinted(printed: ReactNode) {
  return render(
    <UiKitProvider colorScheme="light">
      <style>{printRules()}</style>
      <AppShell
        products={[{ id: 'loomtiq', labelKey: 'shell.product.loomtiq', current: true }]}
        scope={{ branch: 'Riverside plant' }}
        userName="Clerk One"
        userRole=""
        navigation={navigation}
        selectedKey="dispatches"
        screenKey="shipping.title"
        moduleKey="nav.inventory"
        statusBar={{ version: '4.12' }}
      >
        <PageFrame crumbs={[{ labelKey: 'nav.inventory' }]} titleKey="shipping.sheet.title">
          <button type="button">Gate pass</button>
          {printed}
        </PageFrame>
      </AppShell>
    </UiKitProvider>,
  );
}

describe('printing a page of the app', () => {
  let viewport: ReturnType<typeof installViewport>;

  beforeEach(() => {
    viewport = installViewport(1400);
  });

  afterEach(() => {
    viewport.restore();
  });

  it.each([
    [
      'a document',
      <PrintDocument key="document" ariaLabel="Gate pass GP-00001">
        <p>TRK-7781</p>
      </PrintDocument>,
    ],
    [
      'a label sheet',
      <div key="labels" className="lq-label-sheet">
        <p>TRK-7781</p>
      </div>,
    ],
  ])(
    '#1028 TC1 prints %s without the open-screen tabs, the status bar or anything beside it on the page',
    (_, printed) => {
      const { container } = renderPrinted(printed);

      expect(screen.getByText('TRK-7781')).toBeVisible();
      expect(screen.getByText('Gate pass', { selector: 'button' })).not.toBeVisible();
      expect(screen.getByText('Version 4.12')).not.toBeVisible();
      const tabsBar = container.querySelector('.lq-frame-tabs');
      expect(tabsBar).toBeInTheDocument();
      expect(tabsBar).not.toBeVisible();
    },
  );

  it('#1028 TC1 leaves a page that holds no document or label sheet as it is', () => {
    renderPrinted(<p>TRK-7781</p>);

    expect(screen.getByText('TRK-7781')).toBeVisible();
    expect(screen.getByText('Gate pass', { selector: 'button' })).toBeVisible();
  });
});

describe('a printed document', () => {
  const BLACK = 'rgb(0, 0, 0)';
  const WHITE = 'rgb(255, 255, 255)';

  /** A document with an alert, a fact and a plan table, as the screen draws it or as the printer does. */
  function renderPass(media: 'screen' | 'print', colorScheme: 'light' | 'dark' = 'light') {
    render(
      <UiKitProvider colorScheme={colorScheme}>
        <style>{media === 'print' ? `${focusCss}\n${printRules()}` : focusCss}</style>
        <PrintDocument ariaLabel="Gate pass GP-00001">
          <InlineAlert tone="error" title="Cancelled" />
          <FactList entries={[{ key: 'vehicle', label: 'Vehicle', value: 'TRK-7781' }]} />
          <table className="lq-plan-table">
            <thead>
              <tr>
                <th scope="col">Item</th>
              </tr>
            </thead>
          </table>
        </PrintDocument>
      </UiKitProvider>,
    );
    const page = getComputedStyle(screen.getByRole('article'));
    const heading = getComputedStyle(screen.getByRole('columnheader'));
    return { page, heading };
  }

  it('#1123 TC1 prints table headings in the text colour with a line under them', () => {
    const { heading } = renderPass('print');

    expect(heading.color).toBe(BLACK);
    expect(heading.borderBottomWidth).toBe('2px');
  });

  it('#1123 TC1 prints facts, warnings and headings in dark ink on white in the dark theme too', () => {
    const { page } = renderPass('print', 'dark');

    for (const text of ['Vehicle', 'TRK-7781', 'Cancelled', 'Item']) {
      expect(getComputedStyle(screen.getByText(text)).color).toBe(BLACK);
    }
    expect(page.backgroundColor).toBe(WHITE);
    expect(page.colorScheme).toBe('light');
    expect(getComputedStyle(screen.getByRole('alert')).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  });

  it('#1123 TC2 keeps the text of a printed document clear of its frame', () => {
    const { page } = renderPass('print');

    expect(page.padding).toBe('24px');
  });

  it('#1123 TC3 leaves the document on screen as it is', () => {
    const { page, heading } = renderPass('screen');

    expect(page.padding).toBe('24px');
    expect(heading.color).toBe('var(--lq-table-header-text)');
  });
});
