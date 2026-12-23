import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { theme } from 'antd';
import { describe, expect, it } from 'vitest';
import { fontWeightHeading, fontWeightLabel } from './palette';
import { buildChromeTheme, buildTheme } from './themes';

const focusCss = readFileSync(join(__dirname, 'focus.css'), 'utf8');
const shellCss = readFileSync(join(__dirname, '../shell/shell.css'), 'utf8');
const designMd = readFileSync(join(__dirname, '../../DESIGN.md'), 'utf8');

const cardClasses = [
  'lq-section-card',
  'lq-list-card',
  'lq-master-detail',
  'lq-entity-card',
  'lq-policy-card',
  'lq-plan-card',
  'lq-table-card',
  'lq-overview-card',
  'lq-panel',
  'lq-empty',
  'lq-tab-bar',
  'lq-policy-preview',
];

const innerPanelClasses = [
  'lq-section-inset',
  'lq-record-card',
  'lq-movements-wrap',
  'lq-policy-savebar',
];

describe('KIT-12f card radius and button weight', () => {
  it('KIT-12f TC1 cards and sections take the mockup radius of 8 from the theme and the card classes', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const token = theme.getDesignToken(buildTheme(scheme, 'comfortable'));
      expect(token.borderRadiusLG).toBe(8);
    }
    for (const name of cardClasses) {
      expect(focusCss).toMatch(new RegExp(`\\.${name} \\{[^}]*border-radius: 8px;`));
    }
  });

  it('KIT-12f TC2 a button label takes the mockup weight, the heading weight', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const config = buildTheme(scheme, 'comfortable');
      expect(config.components?.Button?.fontWeight).toBe(Number(fontWeightHeading));
    }
    expect(Number(fontWeightHeading)).toBe(800);
  });

  it('#771 TC1 strong text takes the heading weight in every scheme and density', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const density of ['compact', 'comfortable', 'spacious', 'floor'] as const) {
        const token = theme.getDesignToken(buildTheme(scheme, density));
        expect(token.fontWeightStrong).toBe(Number(fontWeightHeading));
      }
    }
  });

  it('#771 TC2 table headers and the header and side menu keep the label weight', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const table = buildTheme(scheme, 'compact').components?.Table;
      expect(table?.fontWeightStrong).toBe(Number(fontWeightLabel));
      const chrome = theme.getDesignToken(buildChromeTheme(scheme, 'compact'));
      expect(chrome.fontWeightStrong).toBe(Number(fontWeightLabel));
    }
  });

  it('#771 TC4 the inner panels take the same radius as the cards around them', () => {
    for (const name of innerPanelClasses) {
      expect(focusCss).toMatch(new RegExp(`\\.${name} \\{[^}]*border-radius: 8px;`));
    }
  });

  it('KIT-12f TC3 the focus ring keeps its 2px outline and 2px offset', () => {
    expect(focusCss).toMatch(
      /\.lq-root button:focus-visible,[^{]*\{\s*outline: 2px solid var\(--lq-color-focus-ring\);\s*outline-offset: 2px;/,
    );
    for (const css of [focusCss, shellCss]) {
      expect(css).not.toMatch(/:focus-visible[^{]*\{[^}]*border-radius/);
    }
  });

  it('KIT-12f TC4 DESIGN.md states the heading size and radius the theme sets', () => {
    const token = theme.getDesignToken(buildTheme('light', 'comfortable'));
    expect(designMd).toContain(`\`fontSizeHeading1\` ${token.fontSizeHeading1}, `);
    expect(designMd).toContain(
      `\`borderRadiusLG\` is ${token.borderRadiusLG} for cards and panels`,
    );
  });
});
