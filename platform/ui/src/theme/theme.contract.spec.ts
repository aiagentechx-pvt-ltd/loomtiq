import { theme, type ThemeConfig } from 'antd';
import { describe, expect, it } from 'vitest';
import { chromeVars, extraCssVariables } from './extra';
import {
  chromeColourIds,
  chromeSet,
  floorDensity,
  fontWeightLabel,
  loomtiqTheme,
  type ColorScheme,
  type Density,
} from './palette';
import { motion } from './motion';
import { shellMetrics } from './shell-metrics';
import { buildChromeTheme, buildTheme } from './themes';

/** `buildChromeTheme` as it was before colour sets, frozen so Ink is held to it. */
function inkChromeBeforeColourSets(
  scheme: ColorScheme,
  density: Density,
  options: { motion?: boolean },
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
      // #771: the page's strong weight is the heading weight; names in the chrome stay labels.
      fontWeightStrong: Number(fontWeightLabel),
      colorBgBase: c.chromeBg,
      colorBgContainer: c.chromeBg,
      colorBgLayout: c.chromeBg,
      colorBgElevated: c.chromeBg,
      colorTextBase: c.chromeTextActive,
      colorText: c.chromeTextActive,
      colorTextHeading: c.chromeTextActive,
      colorTextSecondary: c.chromeText,
      colorTextTertiary: c.chromeText,
      colorTextDescription: c.chromeText,
      colorTextPlaceholder: c.chromeText,
      controlItemBgHover: c.chromeHover,
      controlItemBgActive: c.chromeHover,
      colorSplit: c.chromeBorder,
      colorBgTextHover: c.chromeHover,
      colorBgTextActive: c.chromeHover,
      colorPrimaryBorder: c.chromeTextActive,
    },
    components: {
      ...dark.components,
      Layout: {
        ...dark.components?.Layout,
        headerBg: c.chromeBg,
        siderBg: c.chromeBg,
        triggerBg: c.chromeBg,
        headerColor: c.chromeTextActive,
        headerHeight: shellMetrics.headerHeight,
        headerPadding: '0 20px',
      },
      Button: {
        ...dark.components?.Button,
        controlHeight: shellMetrics.headerControl,
        controlHeightSM: shellMetrics.headerControlSmall,
        paddingInline: 8,
        paddingInlineSM: 8,
        contentFontSize: 14,
        contentFontSizeSM: 12,
        onlyIconSize: shellMetrics.glyphSize,
        defaultBg: field.muted,
        defaultColor: c.chromeTextActive,
        textHoverBg: c.chromeHover,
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
        darkGroupTitleColor: c.chromeText,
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
  same(token.colorPrimary, '#146F7E');
  same(token.colorPrimaryHover, '#2C808A');
  same(token.colorPrimaryActive, '#0A4A57');
  same(token.colorLink, '#146F7E');
  same(token.colorPrimaryBorder, '#146F7E');
  same(token.colorText, '#283739');
  same(token.colorTextSecondary, '#58696C');
  same(token.colorTextDisabled, '#5F6F72');
  same(token.colorBorder, '#7C8E90');
  same(token.colorBorderSecondary, '#E4E4E4');
  same(token.colorBgLayout, '#FAFAFA');
  same(token.colorBgContainer, '#FFFFFF');
  same(token.colorError, '#98343F');
  same(token.colorErrorText, '#98343F');
  same(token.colorSuccess, '#16634F');
  same(token.colorWarning, '#854416');
  same(token.colorInfo, '#2C6090');
  same(token.colorBgSpotlight, '#15272B');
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
    same(token.fontSizeHeading1, 20);
    same(token.borderRadius, 8);
    same(token.borderRadiusLG, 8);
    expect(token.fontFamily.startsWith('"Nunito')).toBe(true);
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
      '0 8px 24px -4px rgba(34,58,79,0.16), 0 2px 6px -2px rgba(34,58,79,0.10)',
    );
    same(light.colorBgElevated, '#FFFFFF');
    const dark = buildTheme('dark', 'compact');
    same(theme.getDesignToken(dark).colorBgElevated, '#21373B');
    same(dark.components?.Modal?.borderRadiusLG, 12);
    same(dark.components?.Dropdown?.borderRadiusLG, 8);
    same(dark.components?.Tooltip?.colorBgSpotlight, '#EAF2F3');
    same(dark.components?.Tooltip?.colorTextLightSolid, '#111F22');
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

  it('#562 TC1 locks floor at 48px controls and 18px text in both schemes', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const config = buildTheme(scheme, 'floor');
      const token = theme.getDesignToken(config);
      same(token.controlHeight, 48);
      same(token.fontSize, 18);
      same(config.components?.Input?.inputFontSize, 18);
      same(config.components?.Select?.optionFontSize, 18);
      same(config.components?.Table?.cellFontSize, 18);
      same(config.components?.Table?.cellPaddingBlock, floorDensity.cellPaddingBlock);
      same(config.components?.Button?.contentFontSize, 18);
      same(token.padding, floorDensity.spacing);
      const vars = extraCssVariables(scheme, 'floor') as Record<string, unknown>;
      expect(vars['--lq-grid-row-height']).toBe(`${floorDensity.rowHeight}px`);
    }
  });

  it('#562 TC1 keeps the scheme text colour on the surface in floor, black on white in light', () => {
    const token = theme.getDesignToken(buildTheme('light', 'floor'));
    same(token.colorText, loomtiqTheme.light.text);
    same(token.colorBgContainer, loomtiqTheme.light.surface);
  });

  it('locks dark compact with antd-derived seeds', () => {
    const token = theme.getDesignToken(buildTheme('dark', 'compact'));
    same(token.colorText, '#EAF2F3');
    same(token.colorBgContainer, '#192C30');
    same(token.colorBgLayout, '#111F22');
    same(token.colorBorder, '#7F989D');
    same(token.colorPrimaryText, '#7DD5E1');
    same(token.colorTextDisabled, '#9DB0B3');
    same(token.colorErrorText, '#FFB2B5');
    same(token.colorBgSpotlight, '#0B1618');
    same(token.colorPrimary, '#6DB8C2');
    same(token.colorLink, '#6DB8C2');
    same(token.colorError, '#DC9A9D');
    same(token.colorSuccess, '#79C1AD');
    same(token.colorWarning, '#D69F74');
    same(token.colorInfo, '#91AECC');
  });

  it('keeps light button fills in dark', () => {
    for (const density of ['compact', 'comfortable'] as const) {
      const button = buildTheme('dark', density).components?.Button;
      same(button?.colorPrimary, '#146F7E');
      same(button?.colorError, '#98343F');
      same(button?.primaryColor, '#FFFFFF');
    }
  });

  it('keeps dark default-button hover and pressed states in the dark primary', () => {
    const button = buildTheme('dark', 'compact').components?.Button;
    same(button?.defaultHoverColor, '#7DD5E1');
    same(button?.defaultHoverBorderColor, '#7DD5E1');
    same(button?.defaultActiveColor, '#7DD5E1');
    same(button?.defaultActiveBorderColor, '#7DD5E1');
    expect(buildTheme('light', 'compact').components?.Button?.defaultHoverColor).toBeUndefined();
  });

  it('pins the notification badge to the danger fill in both schemes', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const badge = buildTheme(scheme, 'compact').components?.Badge;
      same(badge?.colorError, '#98343F');
      same(badge?.colorErrorHover, '#A6535A');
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
      for (const density of ['compact', 'comfortable', 'spacious', 'floor'] as const) {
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
      (['compact', 'comfortable', 'spacious', 'floor'] as const).flatMap((density) => [
        buildTheme(scheme, density),
        buildChromeTheme(scheme, density),
      ]),
    );
    expect(new Set(keys.map(key)).size).toBe(16);
  });

  it('times every transition from the motion tokens, page and chrome, every scheme and density', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const density of ['compact', 'comfortable', 'spacious', 'floor'] as const) {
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
      ['light', '#15272B'],
      ['dark', '#0B1618'],
    ] as const) {
      const config = buildChromeTheme(scheme, 'compact');
      expect(config.inherit).toBe(false);
      const token = theme.getDesignToken(config);
      same(token.colorBgContainer, chromeBg);
      same(token.colorBgElevated, chromeBg);
      same(token.colorText, '#FFFFFF');
      same(token.colorTextHeading, '#FFFFFF');
      same(token.colorTextSecondary, '#B0C0C2');
      same(token.colorTextDescription, '#B0C0C2');
      same(token.controlItemBgHover, 'rgba(255,255,255,0.08)');
      same(token.controlItemBgActive, 'rgba(255,255,255,0.08)');
      same(token.colorPrimaryBorder, '#FFFFFF');
      same(token.colorTextDisabled, '#9DB0B3');
      same(token.controlHeight, 32);
      expect(token.fontFamily.startsWith('"Nunito')).toBe(true);
      same(config.components?.Button?.colorPrimary, '#146F7E');
      same(config.components?.Button?.primaryColor, '#FFFFFF');
      same(config.components?.Menu?.darkItemBg, chromeBg);
    }
  });

  it('builds the ink chrome exactly as before colour sets, css key aside', () => {
    const withoutKey = (config: ThemeConfig) => ({ ...config, cssVar: undefined });
    for (const scheme of ['light', 'dark'] as const) {
      for (const density of ['compact', 'comfortable', 'spacious', 'floor'] as const) {
        for (const options of [{}, { motion: false }]) {
          expect(withoutKey(buildChromeTheme(scheme, density, options))).toEqual(
            withoutKey(inkChromeBeforeColourSets(scheme, density, options)),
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
    expect(chromeVars(chromeSet('mist', 'light'))).toEqual({
      '--lq-chrome-bg': '#E6F6F8',
      '--lq-chrome-text': chromeSet('mist', 'light').text,
      '--lq-chrome-text-active': chromeSet('mist', 'light').textActive,
      '--lq-chrome-marker': chromeSet('mist', 'light').marker,
      '--lq-chrome-hover': chromeSet('mist', 'light').hover,
      '--lq-chrome-on-marker': chromeSet('mist', 'light').onMarker,
      '--lq-chrome-current': chromeSet('mist', 'light').current,
      '--lq-chrome-border': chromeSet('mist', 'light').border,
      '--lq-chrome-field': chromeSet('mist', 'light').field,
      '--lq-chrome-field-border': chromeSet('mist', 'light').fieldBorder,
    });
  });

  it('gives the chrome the density and motion of the page', () => {
    same(theme.getDesignToken(buildChromeTheme('light', 'comfortable')).controlHeight, 36);
    const still = theme.getDesignToken(buildChromeTheme('dark', 'compact', { motion: false }));
    expect(still.motion).toBe(false);
  });
});
