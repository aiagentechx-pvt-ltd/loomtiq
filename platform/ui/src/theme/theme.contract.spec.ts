import { theme, type ThemeConfig } from 'antd';
import { describe, expect, it } from 'vitest';
import { chromeVars, extraCssVariables } from './extra';
import { shellMetrics } from './shell-metrics';
import { buildChromeTheme, buildTheme } from './themes';

/** `buildChromeTheme` as it was before colour sets, frozen so Ink is held to it. */
function inkChromeBeforeColourSets(
  density: Density,
): ThemeConfig {
  const c = loomtiqTheme[scheme];
  const field = loomtiqTheme.dark;
  // The chrome never takes the page colour layer.
  const dark = buildTheme('dark', density, { ...options, page: false });
  return {
    ...dark,
    inherit: false,
    token: {
      ...dark.token,
      colorBgBase: c.chromeBg,
      colorBgContainer: c.chromeBg,
      colorBgLayout: c.chromeBg,
      colorBgElevated: c.chromeBg,
      colorTextBase: c.chromeTextActive,
      colorText: c.chromeTextActive,
      colorTextHeading: c.chromeTextActive,
      colorTextSecondary: c.chromeText,
      colorTextTertiary: c.chromeText,
      colorTextPlaceholder: c.chromeText,
      controlItemBgHover: c.chromeHover,
      controlItemBgActive: c.chromeHover,
      colorSplit: c.chromeBorder,
      colorBgTextHover: c.chromeHover,
      colorBgTextActive: c.chromeHover,
      colorPrimaryBorder: c.chromeTextActive,
    },
    components: {
      Layout: {
        headerBg: c.chromeBg,
        siderBg: c.chromeBg,
        triggerBg: c.chromeBg,
        headerColor: c.chromeTextActive,
        headerHeight: shellMetrics.headerHeight,
        headerPadding: '0 16px',
      },
      Button: {
        ...dark.components?.Button,
        controlHeight: shellMetrics.headerControl,
        controlHeightSM: shellMetrics.headerChip,
        paddingInline: 8,
        paddingInlineSM: 8,
        contentFontSize: 14,
        contentFontSizeSM: 12,
        onlyIconSize: shellMetrics.glyphSize,
        defaultBg: field.muted,
        defaultColor: c.chromeTextActive,
      },
      Input: {
        ...dark.components?.Input,
        controlHeight: shellMetrics.headerControl,
        inputFontSize: 14,
        paddingInline: 12,
        colorBgContainer: field.muted,
        hoverBorderColor: field.controlBorder,
        activeBorderColor: field.controlBorder,
        hoverBg: field.muted,
        activeBg: field.muted,
      },
      Menu: {
        ...dark.components?.Menu,
        darkItemBg: c.chromeBg,
        darkSubMenuItemBg: c.chromeBg,
        darkPopupBg: c.chromeBg,
        darkItemColor: c.chromeText,
        darkItemHoverColor: c.chromeTextActive,
        darkItemSelectedColor: c.chromeTextActive,
        darkItemHoverBg: c.chromeHover,
        darkItemSelectedBg: c.chromeHover,
        itemHeight: 40,
        iconSize: 16,
      },
    },
  };
}

function same(actual: unknown, expected: string | number | boolean) {
  if (typeof actual === 'string' && typeof expected === 'string') {
    expect(actual.toLowerCase()).toBe(expected.toLowerCase());
    return;
  }
  expect(actual).toBe(expected);
}

function lockLightColours(token: ReturnType<typeof theme.getDesignToken>) {
  same(token.colorBgContainer, '#FFFFFF');
}

describe('design token contract', () => {
  it('locks light compact', () => {
    const token = theme.getDesignToken(buildTheme('light', 'compact'));
    lockLightColours(token);
    same(token.controlHeight, 32);
    same(token.controlHeightSM, 24);
    same(token.controlHeightLG, 40);
    same(token.fontSize, 14);
    same(token.fontSizeSM, 12);
  });

  it('locks light comfortable at the C1–C3 canvas sizes', () => {
    const config = buildTheme('light', 'comfortable');
    const token = theme.getDesignToken(config);
    lockLightColours(token);
    same(token.controlHeight, 36);
    same(token.controlHeightSM, 28);
    same(token.controlHeightLG, 40);
    same(config.components?.Input?.inputFontSize, 14);
    same(config.components?.Select?.optionFontSize, 14);
    same(config.components?.Table?.cellFontSize, 14);
    same(config.components?.Button?.paddingInline, 14);
    same(config.components?.Pagination?.itemSize, 28);
  });

  it('keeps compact at its sizes', () => {
    const config = buildTheme('light', 'compact');
    same(config.components?.Input?.inputFontSize, 13);
    same(config.components?.Select?.optionFontSize, 13);
    same(config.components?.Table?.cellFontSize, 13);
    expect(config.components?.Button?.paddingInline).toBeUndefined();
    expect(config.components?.Pagination?.itemSize).toBeUndefined();
    expect(config.components?.Tabs?.horizontalItemPadding).toBeUndefined();
    for (const name of ['Checkbox', 'Radio', 'Switch', 'Steps'] as const) {
      const sizes = config.components?.[name] as Record<string, unknown> | undefined;
      for (const key of ['controlInteractiveSize', 'radioSize', 'trackHeight', 'iconSize']) {
        expect(sizes?.[key]).toBeUndefined();
      }
    }
    expect(config.components?.DatePicker?.cellHeight).toBeUndefined();
  });

  it('draws overlays from the C1–C3 canvas: shadow, radii and the dark elevated surface', () => {
    const light = theme.getDesignToken(buildTheme('light', 'compact'));
    same(
      light.boxShadow,
    );
    same(light.colorBgElevated, '#FFFFFF');
    const dark = buildTheme('dark', 'compact');
  });

  it('keeps the page colour layer out of the chrome', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const chrome = buildChromeTheme(scheme, 'comfortable').components;
      expect(chrome?.Input?.activeShadow).toBeUndefined();
      expect(chrome?.Tooltip?.colorBgSpotlight).toBeUndefined();
      expect(chrome?.Alert?.colorInfo).toBeUndefined();
      expect(chrome?.Select?.optionActiveBg).toBeUndefined();
    }
  });

  it('locks spacious in both schemes', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const config = buildTheme(scheme, 'spacious');
      same(theme.getDesignToken(config).controlHeight, 48);
      same(config.components?.Table?.cellPaddingBlock, 18);
      const vars = extraCssVariables(scheme, 'spacious') as Record<string, unknown>;
      expect(vars['--lq-grid-row-height']).toBe('56px');
      expect(vars['--lq-grid-header-height']).toBe('52px');
      const key = (c: ReturnType<typeof buildTheme>) =>
        typeof c.cssVar === 'object' ? c.cssVar.key : undefined;
      expect(key(config)).not.toBe(key(buildTheme(scheme, 'comfortable')));
    }
  });

  it('locks dark compact with antd-derived seeds', () => {
    const token = theme.getDesignToken(buildTheme('dark', 'compact'));
  });

  it('keeps light button fills in dark', () => {
    for (const density of ['compact', 'comfortable'] as const) {
      const button = buildTheme('dark', density).components?.Button;
      same(button?.primaryColor, '#FFFFFF');
    }
  });

  it('keeps dark default-button hover and pressed states in the dark primary', () => {
    const button = buildTheme('dark', 'compact').components?.Button;
    expect(buildTheme('light', 'compact').components?.Button?.defaultHoverColor).toBeUndefined();
  });

  it('pins the notification badge to the danger fill in both schemes', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const badge = buildTheme(scheme, 'compact').components?.Badge;
    }
  });

  it('sets 13px menus and the table padding per density', () => {
    same(buildTheme('light', 'compact').components?.Menu?.fontSize, 13);
    same(buildChromeTheme('light', 'compact').components?.Menu?.fontSize, 13);
    same(buildTheme('light', 'compact').components?.Table?.cellPaddingBlock, 8);
    same(buildTheme('light', 'comfortable').components?.Table?.cellPaddingBlock, 10);
  });

  it('folds a menu to the collapsed sider width, page and chrome, every scheme and density', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const density of ['compact', 'comfortable', 'spacious'] as const) {
        const sider = extraCssVariables(scheme, density) as Record<string, string>;
        const width = sider['--lq-sider-collapsed-width'];
        for (const config of [buildTheme(scheme, density), buildChromeTheme(scheme, density)]) {
          expect(`${String(config.components?.Menu?.collapsedWidth)}px`).toBe(width);
        }
      }
    }
  });

  it('gives each config its own css variable key', () => {
    const key = (config: ReturnType<typeof buildTheme>) =>
      typeof config.cssVar === 'object' ? config.cssVar.key : undefined;
    const keys = (['light', 'dark'] as const).flatMap((scheme) =>
      (['compact', 'comfortable', 'spacious'] as const).flatMap((density) => [
        buildTheme(scheme, density),
        buildChromeTheme(scheme, density),
      ]),
    );
    expect(new Set(keys.map(key)).size).toBe(12);
  });

  it('times every transition from the motion tokens, page and chrome, every scheme and density', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const density of ['compact', 'comfortable', 'spacious'] as const) {
        for (const config of [buildTheme(scheme, density), buildChromeTheme(scheme, density)]) {
          const token = theme.getDesignToken(config);
          expect(token.motionDurationFast).toBe('0.12s');
          expect(token.motionDurationMid).toBe('0.2s');
          expect(token.motionDurationSlow).toBe('0.28s');
          expect(token.motionEaseInOut).toBe(motion.ease);
          expect(token.motionEaseOut).toBe(motion.ease);
        }
        const vars = extraCssVariables(scheme, density) as Record<string, string>;
        expect(vars['--lq-motion-fast']).toBe('120ms');
        expect(vars['--lq-motion-mid']).toBe('200ms');
        expect(vars['--lq-motion-slow']).toBe('280ms');
        expect(vars['--lq-motion-ease']).toBe(motion.ease);
        expect(vars['--lq-motion-ease-exit']).toBe(motion.easeExit);
      }
    }
  });

  it('turns motion off on request', () => {
    const token = theme.getDesignToken(buildTheme('light', 'compact', { motion: false }));
    expect(token.motion).toBe(false);
  });

  it('builds the chrome from the dark theme and inherits nothing from the page', () => {
    for (const [scheme, chromeBg] of [
    ] as const) {
      const config = buildChromeTheme(scheme, 'compact');
      expect(config.inherit).toBe(false);
      const token = theme.getDesignToken(config);
      same(token.colorBgContainer, chromeBg);
      same(token.colorBgElevated, chromeBg);
      same(token.colorText, '#FFFFFF');
      same(token.colorTextHeading, '#FFFFFF');
      same(token.controlItemBgHover, 'rgba(255,255,255,0.08)');
      same(token.controlItemBgActive, 'rgba(255,255,255,0.08)');
      same(token.colorPrimaryBorder, '#FFFFFF');
      same(token.controlHeight, 32);
      same(config.components?.Button?.primaryColor, '#FFFFFF');
      same(config.components?.Menu?.darkItemBg, chromeBg);
    }
  });

    for (const scheme of ['light', 'dark'] as const) {
      for (const density of ['compact', 'comfortable', 'spacious'] as const) {
          );
        }
      }
    }
  });

  it('builds Ink when no colour is given', () => {
    expect(buildChromeTheme('light', 'compact')).toEqual(
      buildChromeTheme('light', 'compact', { colour: 'ink' }),
    );
  });

  it('keys the chrome css variables by colour, scheme and density', () => {
    const key = (config: ThemeConfig) =>
      typeof config.cssVar === 'object' ? config.cssVar.key : undefined;
    expect(key(buildChromeTheme('dark', 'comfortable'))).toBe('chrome-ink-dark-comfortable');
    const keys = chromeColourIds.map((colour) =>
      key(buildChromeTheme('light', 'compact', { colour })),
    );
    expect(new Set(keys).size).toBe(chromeColourIds.length);
  });

  it.each(['cloud', 'bright'] as const)(
    'paints the light colour set %s on the light theme, with both menu themes on the set',
    (colour) => {
      for (const scheme of colour === 'bright'
        ? (['light', 'dark'] as const)
        : (['light'] as const)) {
        const set = chromeSet(colour, scheme);
        const config = buildChromeTheme(scheme, 'compact', { colour });
        expect(config.algorithm).toBe(theme.defaultAlgorithm);
        const token = theme.getDesignToken(config);
        same(token.colorBgContainer, set.bg);
        same(token.colorText, set.textActive);
        same(token.colorTextSecondary, set.text);
        same(token.colorBorder, set.fieldBorder);
        same(token.colorPrimaryBorder, set.textActive);
        same(token.colorTextDisabled, set.disabled);
        same(token.colorFillTertiary, set.field);
        const menu = config.components?.Menu;
        for (const [bg, color, selected, selectedColor] of [
          [
            menu?.darkItemBg,
            menu?.darkItemColor,
            menu?.darkItemSelectedBg,
            menu?.darkItemSelectedColor,
          ],
          [menu?.itemBg, menu?.itemColor, menu?.itemSelectedBg, menu?.itemSelectedColor],
        ]) {
          same(bg, set.bg);
          same(color, set.text);
          same(selected, set.hover);
          same(selectedColor, set.current);
        }
        same(config.components?.Input?.colorBgContainer, set.field);
        same(config.components?.Input?.hoverBorderColor, set.fieldBorder);
        const button = config.components?.Button;
        same(button?.defaultBg, set.field);
        same(button?.defaultHoverColor, set.buttonHover);
        same(button?.defaultActiveColor, set.buttonHover);
        same(button?.defaultHoverBorderColor, set.buttonHover);
        same(button?.defaultActiveBorderColor, set.buttonHover);
      }
      expect(buildChromeTheme('light', 'compact', { colour: 'deep' }).algorithm).toBe(
        theme.darkAlgorithm,
      );
    },
  );

  it('draws the current menu item in the current colour, the hover button and chip from the set', () => {
    const set = chromeSet('cloud', 'dark');
    const config = buildChromeTheme('dark', 'compact', { colour: 'cloud' });
    same(config.components?.Menu?.darkItemSelectedColor, set.current);
    same(config.components?.Button?.defaultHoverColor, set.buttonHover);
    same(theme.getDesignToken(config).colorFillTertiary, set.field);
    same(
      theme.getDesignToken(buildChromeTheme('light', 'compact', { colour: 'deep' }))
        .colorFillTertiary,
      chromeSet('deep', 'light').field,
    );
  });

  it('gives a colour set as the chrome css variables, Ink matching the root', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const root = extraCssVariables(scheme, 'compact') as Record<string, string>;
      const ink = chromeVars(chromeSet('ink', scheme));
      for (const name of [
        'bg',
        'text',
        'text-active',
        'marker',
        'hover',
        'on-marker',
        'current',
      ] as const) {
        expect(ink[`--lq-chrome-${name}`]).toBe(root[`--lq-chrome-${name}`]);
      }
    }
    });
  });

  it('gives the chrome the density and motion of the page', () => {
    same(theme.getDesignToken(buildChromeTheme('light', 'comfortable')).controlHeight, 36);
    const still = theme.getDesignToken(buildChromeTheme('dark', 'compact', { motion: false }));
    expect(still.motion).toBe(false);
  });
});
