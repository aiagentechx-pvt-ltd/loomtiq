import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const NARROW_FRAME = '(max-width: 991px)';
const PHONE = '(max-width: 575px)';
const TOUCH = '(pointer: coarse)';
const EVERY_WIDTH = '';

const sheet = document.createElement('style');

// The unit tests have no layout, so these read which rules apply at which width.
beforeAll(() => {
  sheet.textContent = readFileSync(join(__dirname, 'shell.css'), 'utf8');
  document.head.append(sheet);
});

afterAll(() => {
  sheet.remove();
});

/** Each value the stylesheet gives this property of a selector, with the condition it stands under. */
function valuesOf(selector: string, property: string): [condition: string, value: string][] {
  const under = (condition: string, rules: CSSRuleList): [string, string][] =>
    [...rules].flatMap((rule): [string, string][] => {
      if (rule instanceof CSSMediaRule) return under(rule.conditionText, rule.cssRules);
      if (!(rule instanceof CSSStyleRule)) return [];
      const isOfSelector = rule.selectorText.split(/,\s*/).includes(selector);
      const value = rule.style.getPropertyValue(property);
      return isOfSelector && value !== '' ? [[condition, value]] : [];
    });
  if (!sheet.sheet) throw new Error('shell.css did not load into the test document.');
  return under(EVERY_WIDTH, sheet.sheet.cssRules);
}

describe('shell rules for narrow screens', () => {
  it('#1349 TC1 #1369 TC3 the header search takes up to 560px, and is a 36px button on a narrow frame only', () => {
    expect(valuesOf('.lq-search-trigger', 'flex')).toEqual([[EVERY_WIDTH, '0 4 560px']]);
    expect(valuesOf('button.lq-search-trigger', 'flex')).toEqual([[NARROW_FRAME, '0 0 auto']]);
    expect(valuesOf('button.lq-search-trigger', 'width')).toEqual([[NARROW_FRAME, '36px']]);
  });

  it('#1349 TC2 the narrow button shows its icon alone, with no cut-off text or key', () => {
    for (const part of ['.lq-search-trigger-text', '.lq-search-trigger-key']) {
      expect(valuesOf(`button.lq-search-trigger ${part}`, 'display')).toEqual([
        [NARROW_FRAME, 'none'],
      ]);
      expect(valuesOf(`.lq-search-trigger ${part}`, 'display')).toEqual([]);
    }
  });

  it('#1349 TC3 the command search hides its key hints on a phone only', () => {
    expect(valuesOf('.lq-command-keys', 'display')).toEqual([
      [EVERY_WIDTH, 'flex'],
      [PHONE, 'none'],
    ]);
  });

  it('#1349 TC4 the module tiles are narrower on a phone only', () => {
    expect(valuesOf('.lq-launcher-grid', 'grid-template-columns')).toEqual([
      [EVERY_WIDTH, 'repeat(auto-fill, minmax(208px, 1fr))'],
      [PHONE, 'repeat(auto-fill, minmax(156px, 1fr))'],
    ]);
  });

  it('#1349 TC4 the page steps of Recent are 44px on a touch screen only', () => {
    for (const side of ['width', 'height']) {
      expect(valuesOf('.lq-home-pager .lq-grid-pager-step', side)).toEqual([[TOUCH, '44px']]);
    }
  });

  it('#1349 TC5 no rule hides the key or the text class on its own, so the module launcher keeps its Esc hint', () => {
    expect(valuesOf('.lq-search-trigger-key', 'display')).toEqual([]);
    expect(valuesOf('.lq-search-trigger-text', 'display')).toEqual([]);
  });
});
