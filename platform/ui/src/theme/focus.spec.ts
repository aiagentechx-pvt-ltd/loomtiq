import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigProvider, Tabs } from 'antd';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { extraCssVariables } from './extra';
import { loomtiqTheme } from './palette';
import { buildTheme } from './themes';

const focusCss = readFileSync(join(__dirname, 'focus.css'), 'utf8');
const shellCss = readFileSync(join(__dirname, '../shell/shell.css'), 'utf8');

function variablesIn(css: string): string[] {
  return [...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((match) => match[1] ?? '');
}

describe('kit stylesheets', () => {
  it('#546 TC1 emits --lq-font-weight-heading from the provider in every scheme and density', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const density of ['compact', 'comfortable', 'spacious', 'floor'] as const) {
        const vars = extraCssVariables(scheme, density) as Record<string, string>;
        expect(vars['--lq-font-weight-heading']).toBe('800');
      }
    }
  });

  it('#561 TC3 lists chart series 5 and 6 in every scheme and density', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const density of ['compact', 'comfortable', 'spacious', 'floor'] as const) {
        const vars = extraCssVariables(scheme, density) as Record<string, string>;
        expect(vars['--lq-chart-series-5'], `${scheme} ${density} series 5`).toMatch(
          /^#[0-9A-F]{6}$/i,
        );
        expect(vars['--lq-chart-series-6'], `${scheme} ${density} series 6`).toMatch(
          /^#[0-9A-F]{6}$/i,
        );
        expect(vars['--lq-chart-series-7']).toBeUndefined();
      }
    }
  });

  it('#559 TC1 emits emphasis and figure weights from the provider in every scheme and density', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const density of ['compact', 'comfortable', 'spacious', 'floor'] as const) {
        const vars = extraCssVariables(scheme, density) as Record<string, string>;
        expect(vars['--lq-font-weight-emphasis']).toBe('700');
        expect(vars['--lq-font-weight-figure']).toBe('900');
      }
    }
    expect(variablesIn(focusCss)).toContain('--lq-font-weight-figure');
    expect(focusCss).toMatch(
      /\.lq-scan-result-word \{[^}]*font-weight: var\(--lq-font-weight-figure\)/,
    );
  });

  it('#2317 TC1 keeps a text field of a plan table at least 100px wide', () => {
    expect(focusCss).toMatch(/\.lq-plan-table td \.ant-input \{\s*min-width: 100px;/);
  });

  it('#2317 TC2 lets a plan table row grow with a text above its actions', () => {
    expect(focusCss).toMatch(/\.lq-plan-table \.lq-row-actions \{\s*height: auto;/);
  });

  it('#2317 TC3 leaves space above and below the text of a plan table cell', () => {
    expect(focusCss).toMatch(/\.lq-plan-table td \{\s*height: 44px;\s*padding: 4px 12px;/);
  });

  it('#2317 TC4 gives a narrow cell-sized meter a 120px floor', () => {
    expect(focusCss).toMatch(
      /\.lq-stacked-meter\[data-size='cell-narrow'\] \{\s*min-width: 120px;\s*height: 14px;\s*border-radius: 4px;\s*\}/,
    );
  });

  it('#2331 TC1 holds hidden text of a plan table inside its scroll region', () => {
    expect(focusCss).toMatch(/\.lq-list-card > \.lq-plan-table-scroll \{\s*position: relative;/);
  });

  it('#819 TC1 gives a cell-sized stacked meter a 240px floor, a 14px height and a 4px radius', () => {
    expect(focusCss).toMatch(
      /\.lq-stacked-meter\[data-size='cell'\] \{\s*min-width: 240px;\s*height: 14px;\s*border-radius: 4px;\s*\}/,
    );
  });

  it('read only variables the provider sets', () => {
    const used = [...variablesIn(focusCss), ...variablesIn(shellCss)];
    expect(used.length).toBeGreaterThan(0);
    for (const scheme of ['light', 'dark'] as const) {
      const defined = Object.keys(extraCssVariables(scheme, 'compact'));
      for (const name of used) {
        expect(defined, name).toContain(name);
      }
    }
  });

  it('#543 TC3 draws the KpiTile icon at 20px inside its well', () => {
    expect(focusCss).toMatch(/\.lq-kpi-well > svg \{\s*width: 20px;\s*height: 20px;\s*\}/);
  });

  it('draws an invalid field and a changed-field label in the scheme colours', () => {
    expect(focusCss).toMatch(
      /\.lq-field-invalid \.ant-input \{\s*border: 2px solid var\(--lq-negative\);/,
    );
    expect(focusCss).toMatch(/\.lq-changed-label \{[^}]*color: var\(--lq-color-changed-border\);/);
  });

  it('rings a field with a prefix or suffix once, round the whole field', () => {
    expect(focusCss).toMatch(
      /\.lq-root \.ant-input-affix-wrapper:has\(> input:focus-visible\) \{\s*outline: 2px solid var\(--lq-color-focus-ring\);/,
    );
    expect(focusCss).toMatch(
      /\.lq-root \.ant-input-affix-wrapper > input:focus-visible \{\s*outline: none;/,
    );
  });

  it('draws the sign-out submit button as a menu item, ringed on its row', () => {
    expect(shellCss).toMatch(
      /\.lq-menu-submit \{[^}]*background: none;[^}]*border: 0;[^}]*font: inherit;[^}]*color: inherit;/,
    );
    expect(shellCss).toMatch(
      /\.lq-root \.ant-dropdown-menu-item:has\(\.lq-menu-submit:focus-visible\) \{\s*outline: 2px solid var\(--lq-color-focus-ring\);/,
    );
  });

  it('#546 TC1 keeps the scan result word on the tone colour, not --lq-text on the copy block', () => {
    expect(focusCss).toMatch(/\.lq-scan-result-copy \{[^}]*\}/);
    expect(focusCss).not.toMatch(/\.lq-scan-result-copy \{[^}]*color: var\(--lq-text\)/);
    expect(focusCss).toMatch(/\.lq-scan-result-word \{[^}]*color: inherit/);
    expect(focusCss).toMatch(/\.lq-scan-result-detail \{[^}]*color: var\(--lq-text\)/);
    expect(focusCss).toMatch(
      /\.lq-scan-result\[data-tone='ok'\] \{[^}]*color: var\(--lq-tone-blue-strong\)/,
    );
  });

  it('#547 TC2 beats antd disabled fill with a dashed ink edge on DisabledReason', () => {
    const rule = /\.lq-root \.lq-disabled-reason button\.ant-btn:disabled \{([^}]*)\}/.exec(
      focusCss,
    );
    expect(rule).toBeTruthy();
    const body = rule?.[1] ?? '';
    expect(body).toContain('--lq-btn-border-style: dashed');
    expect(body).toContain('border-style: dashed');
    expect(body).toContain('border-color: var(--lq-disabled)');
  });

  it('#792 TC1 keeps the text in single-line plan table cells on one line', () => {
    expect(focusCss).toMatch(
      /\.lq-plan-table-scroll-single-line \.lq-plan-table td \{[^}]*white-space: nowrap;/,
    );
  });

  it('#1130 TC1 puts the numbers and the number headings of a plan table at the end of the cell', () => {
    expect(focusCss).toMatch(
      /\.lq-plan-table th\.lq-qty,\n\.lq-plan-table td\.lq-qty \{[^}]*text-align: end;/,
    );
    expect(focusCss).toMatch(/\.lq-plan-table td\.lq-qty input \{[^}]*text-align: inherit;/);
  });

  it('SP-T02 TC3 draws a plan table header in the table header colours, bold, with no hex value', () => {
    expect(focusCss).toMatch(
      /\.lq-plan-table thead th \{[^}]*font-weight: 600;[^}]*color: var\(--lq-table-header-text\);[^}]*background: var\(--lq-table-header\);/,
    );
    expect(focusCss).not.toMatch(/#[0-9A-Fa-f]{3,8}/);
  });

  it('KIT-12a TC2 draws the focus ring and icons on a list header in the header text colour', () => {
    for (const head of [
      '.lq-plan-table thead',
      '.lq-line-items thead',
      '.lq-matrix thead',
      '.lq-movements thead',
      '.lq-root .ant-table-thead',
      '.lq-root .ag-header',
    ]) {
      const selector = head.replaceAll('.', '\\.');
      expect(focusCss).toMatch(
        new RegExp(
          `${selector}(?:,[^{]*)?\\s*\\{[^}]*--lq-color-focus-ring: var\\(--lq-table-header-text\\)`,
        ),
      );
    }
    expect(focusCss).toMatch(
      /\.lq-root \.ag-header-cell:focus-visible,[^{]*\{[^}]*outline: 2px solid var\(--lq-color-focus-ring\);/,
    );
    expect(focusCss).toMatch(
      /\.lq-root \.ag-header \.ag-icon,[^{]*\{[^}]*color: var\(--lq-table-header-text\);/,
    );
  });

  it('KIT-12a TC5 draws the matrix, movements and loading headers in the table header fill', () => {
    for (const head of [
      '.lq-matrix thead th',
      '.lq-movements thead th',
      '.lq-table-skeleton-head',
    ]) {
      const selector = head.replaceAll('.', '\\.');
      expect(focusCss).toMatch(
        new RegExp(`${selector} \\{[^}]*background: var\\(--lq-table-header\\);`),
      );
    }
  });

  it('KIT-12a TC6 draws sorted, hovered and checkbox states on the header in the header colours', () => {
    expect(focusCss).toMatch(
      /\.ant-table-column-has-sorters:focus-visible \{[^}]*color: var\(--lq-table-header-text\);/,
    );
    expect(focusCss).toMatch(
      /\.ant-table-column-sorter-up\.active,[^{]*\{[^}]*color: var\(--lq-table-header-text\);/,
    );
    expect(focusCss).toMatch(/--ag-checkbox-checked-shape-color: var\(--lq-table-header\);/);
    expect(focusCss).toMatch(/--ag-focus-shadow: 0 0 0 2px var\(--lq-table-header-text\);/);
    expect(focusCss).toMatch(
      /\.ant-checkbox-wrapper:has\(\.ant-checkbox-input:focus-visible\) \{[^}]*outline-color: var\(--lq-table-header-text\);/,
    );
  });

  it('KIT-10 B-TC3 draws a selected plan table row on the primary tint', () => {
    expect(focusCss).toMatch(
      /\.lq-plan-table tbody tr\[aria-selected='true'\] \{[^}]*background: var\(--lq-primary-soft\);/,
    );
  });

  it('KIT-11 TC2 draws a marked tile with a 3px outline', () => {
    expect(focusCss).toMatch(
      /\.lq-tile-map-tile\[data-marked\] \{[^}]*outline: 3px solid var\(--lq-text\);/,
    );
  });

  it.each(['light', 'dark'] as const)(
    'KIT-12e TC1 draws every tab label in the heading weight, the selected one in the kit primary in %s',
    (scheme) => {
      expect(focusCss).toMatch(
        /\.lq-root \.ant-tabs-tab \.ant-tabs-tab-btn \{[^}]*font-weight: var\(--lq-font-weight-heading\);/,
      );
      expect(focusCss).not.toMatch(/ant-tabs-tab-active \.ant-tabs-tab-btn \{[^}]*font-weight/);
      const tabs = buildTheme(scheme, 'compact').components?.Tabs;
      expect(tabs?.itemSelectedColor).toBe(loomtiqTheme[scheme].primary);
    },
  );

  it.each(['light', 'dark'] as const)(
    'KIT-12e TC2 draws the tab ink bar 3px thick in the kit primary in %s',
    (scheme) => {
      const config = buildTheme(scheme, 'comfortable');
      expect(config.components?.Tabs?.inkBarColor).toBe(loomtiqTheme[scheme].primary);
      render(
        createElement(
          ConfigProvider,
          { theme: config },
          createElement(Tabs, { items: [{ key: 'a', label: 'One' }] }),
        ),
      );
      const css = [...document.querySelectorAll('style')].map((tag) => tag.textContent).join('\n');
      const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
      const barHeight = rules
        .filter(([, selector = '']) => selector.includes('ant-tabs-ink-bar'))
        .map(([, , body = '']) => /(?:^|[;\s])height:\s*var\((--lq-[a-z0-9-]+)\)/.exec(body)?.[1])
        .find((name) => name !== undefined);
      expect(barHeight).toBeDefined();
      const definition = rules
        .filter(([, selector = '']) => selector.includes(`.${scheme}-comfortable.ant-tabs-css-var`))
        .map(([, , body = '']) => new RegExp(`${barHeight}:\\s*([^;]+)`).exec(body)?.[1])
        .find((value) => value !== undefined);
      expect(definition?.trim()).toBe('3px');
      cleanup();
    },
  );

  it.each([
    ['compact', 13],
    ['comfortable', 13],
    ['spacious', 13],
    ['floor', 18],
  ] as const)('KIT-12e TC5 sizes the %s tab label at %i px', (density, size) => {
    const tabs = buildTheme('light', density).components?.Tabs;
    expect(tabs?.titleFontSize).toBe(size);
    expect(tabs?.titleFontSizeSM).toBe(size);
  });

  it.each(['light', 'dark'] as const)(
    'KIT-12e TC3 keeps the idle tab label in the secondary text colour in %s',
    (scheme) => {
      const tabs = buildTheme(scheme, 'compact').components?.Tabs;
      expect(tabs?.itemColor).toBe(loomtiqTheme[scheme].secondary);
    },
  );

  it('#793 draws a page title with and without a subtitle at the one page title size and heading weight', () => {
    const rule =
      /\.lq-page-heading > header > h1,\s*\.lq-page-heading-text > header > h1 \{([^}]*)\}/.exec(
        focusCss,
      );
    expect(rule?.[1]).toMatch(/font-size: var\(--lq-page-title-size\);/);
    expect(rule?.[1]).toMatch(/font-weight: var\(--lq-font-weight-heading\);/);
    const vars = extraCssVariables('light', 'compact') as Record<string, string>;
    expect(vars['--lq-page-title-size']).toBe('24px');
  });

  it('#793 lets the page heading wrap so the actions drop under the heading text', () => {
    const heading = /\.lq-page-heading \{([^}]*)\}/.exec(shellCss);
    expect(heading?.[1]).toMatch(/display: flex;/);
    expect(heading?.[1]).toMatch(/flex-wrap: wrap;/);
    expect(heading?.[1]).toMatch(/justify-content: space-between;/);
    expect(shellCss).toMatch(
      /\.lq-page-heading > header,\s*\.lq-page-heading-text \{[^}]*flex: 1 1 320px;/,
    );
  });
});
