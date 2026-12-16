import { describe, expect, it } from 'vitest';
import {
  buttonFills as catalogueButtonFills,
  chromeSet as catalogueChromeSet,
  fontFamily as catalogueFontFamily,
  loomtiqTheme,
  motion as catalogueMotion,
} from '@loomtiq/tokens';
import { motion } from './motion';
import { buttonFills } from './palette-fills';
import {
  chromeSet as uiChromeSet,
  fontFamily as uiFontFamily,
  loomtiqTheme as uiLoomtiqTheme,
} from './palette';
import { extraCssVariables } from './extra';

describe('theme tokens', () => {
  it('F01b TC1 ui re-exports match the tokens package', () => {
    expect(uiLoomtiqTheme).toBe(loomtiqTheme);
    expect(uiChromeSet).toBe(catalogueChromeSet);
    expect(motion).toBe(catalogueMotion);
    expect(buttonFills).toBe(catalogueButtonFills);
    expect(uiFontFamily).toBe(catalogueFontFamily);
  });

  it('F01b TC2 --lq-font-weight-heading stays 800', () => {
    const vars = extraCssVariables('light', 'compact') as Record<string, string>;
    expect(vars['--lq-font-weight-heading']).toBe('800');
    expect(vars['--lq-font-weight-label']).toBe('600');
  });
});
