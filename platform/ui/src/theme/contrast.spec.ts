import { cleanup, render } from '@testing-library/react';
import { ConfigProvider, theme, type GlobalToken } from 'antd';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { contrastRatio } from './contrast';
import { extraCssVariables } from './extra';
import {
  buttonFills,
  tonalButtonFills,
  chromeColourIds,
  chromeSet,
  loomtiqTheme,
  solidTones,
  type ChromeColour,
  type ColorScheme,
  type Density,
} from './palette';
import { buildChromeTheme, buildTheme } from './themes';

type Kind = 'text' | 'non-text' | 'decorative';

interface Pair {
  name: string;
  foreground: string;
  background: string;
  kind: Kind;
}

/** Alias tokens that a component sets for itself. */
type ComponentOverrides = Partial<
  Record<'colorPrimary' | 'colorPrimaryHover' | 'colorPrimaryActive' | 'colorError', string>
>;

function overrides(component: object | undefined): ComponentOverrides {
  return { ...component };
}

function channels(colour: string): [number, number, number, number] {
  const fn = /^rgba?\(([^)]+)\)$/.exec(colour.replace(/\s/g, ''));
  if (fn?.[1]) {
    const [r = 0, g = 0, b = 0, a = 1] = fn[1].split(',').map((part) => Number.parseFloat(part));
    return [r, g, b, a];
  }
  const digits = colour.replace('#', '');
  const hex = digits.length <= 4 ? [...digits].map((digit) => digit + digit).join('') : digits;
  if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) {
    throw new Error(`Not a colour: "${colour}"`);
  }
  const part = (i: number) => Number.parseInt(hex.slice(i, i + 2), 16);
  return [part(0), part(2), part(4), hex.length === 8 ? part(6) / 255 : 1];
}

/** A colour with alpha, composited over a solid backdrop, as solid hex. */
function flatten(colour: string, backdrop: string): string {
  const [r, g, b, a] = channels(colour);
  const [br, bg, bb] = channels(backdrop);
  const mix = (top: number, bottom: number) =>
    Math.round(top * a + bottom * (1 - a))
      .toString(16)
      .padStart(2, '0');
  return `#${mix(r, br)}${mix(g, bg)}${mix(b, bb)}`;
}

/** Tokens as a component in the header or side menu reads them: chrome nested in the page. */
function chromeTokens(scheme: ColorScheme, density: Density, colour: ChromeColour): GlobalToken {
  let token: GlobalToken | undefined;
  function Probe() {
    token = theme.useToken().token;
    return null;
  }
  render(
    createElement(UiKitProvider, {
      colorScheme: scheme,
      density,
      children: createElement(ConfigProvider, {
        theme: buildChromeTheme(scheme, density, { colour }),
        children: createElement(Probe),
      }),
    }),
  );
  cleanup();
  if (!token) {
    throw new Error('The chrome token probe did not render.');
  }
  return token;
}

/** The pairs drawn in a header or rail painted with one colour set. */
function chromePairs(colour: ChromeColour, scheme: ColorScheme, density: Density): Pair[] {
  const set = chromeSet(colour, scheme);
  const chrome = chromeTokens(scheme, density, colour);
  const chromeButton = { ...chrome.Button, ...overrides(chrome.Button) };
  const chromeBadge = overrides(chrome.Badge);
  const chromeComponents = buildChromeTheme(scheme, density, { colour }).components;
  // The header's search field and create button sit on this fill, not on the chrome colour.
  const field = flatten(chromeComponents?.Input?.colorBgContainer ?? '', set.bg);
  const createFill = flatten(chromeComponents?.Button?.defaultBg ?? '', set.bg);
  const hover = flatten(set.hover, set.bg);
  const pairs: Pair[] = [];
  const text = (name: string, foreground: string, background: string) =>
    pairs.push({ name, foreground, background, kind: 'text' });
  const nonText = (name: string, foreground: string, background: string) =>
    pairs.push({ name, foreground, background, kind: 'non-text' });

  text('Chrome text on chrome', chrome.colorText, chrome.colorBgContainer);
  text('Chrome secondary text on chrome', chrome.colorTextSecondary, chrome.colorBgContainer);
  text(
    'Chrome text on a hovered menu item',
    chrome.colorText,
    flatten(chrome.controlItemBgHover, chrome.colorBgElevated),
  );
  text('Chrome heading on a chrome popup', chrome.colorTextHeading, chrome.colorBgElevated);
  text('Chrome disabled text on a chrome popup', chrome.colorTextDisabled, chrome.colorBgElevated);
  text('Side menu item on chrome', chrome.Menu?.darkItemColor ?? '', chrome.Menu?.darkItemBg ?? '');
  text(
    'Chrome badge count on its fill',
    chrome.colorTextLightSolid,
    chromeBadge.colorError ?? chrome.colorError,
  );
  // On a light base the button keeps antd's own primary colours.
  text(
    'Chrome primary button label',
    chromeButton.primaryColor ?? chrome.colorTextLightSolid,
    chromeButton.colorPrimary ?? chrome.colorPrimary,
  );
  text('Rail item on the chrome rail', set.text, set.bg);
  text('Hovered rail item on the chrome rail', set.textActive, hover);
  // A hovered rail item that is not current, and the branch label in the hovered scope button.
  text('Muted text on a hovered item', set.text, hover);
  text('Rail current item', set.current, hover);
  text('Current screen on its fill in the side tree', set.current, set.selected ?? hover);
  text('Avatar initials on the marker', set.onMarker, set.marker);
  text('Header search placeholder on its field', chrome.colorTextPlaceholder, field);
  text('Header search text on its field', chrome.colorText, field);
  text('Header search key hint on its field', chrome.colorTextSecondary, field);
  text('Search text on its field', set.textActive, flatten(set.field, set.bg));
  text('Search placeholder on its field', set.text, flatten(set.field, set.bg));
  text(
    'Filled chrome control on its fill',
    chrome.colorText,
    flatten(chrome.colorFillTertiary, set.bg),
  );
  // For a filled default button, antd draws its hover and pressed fills from these tokens.
  text(
    'Filled chrome control on its fill when hovered',
    chrome.colorText,
    flatten(chrome.colorFillSecondary, set.bg),
  );
  text(
    'Filled chrome control on its fill when pressed',
    chrome.colorText,
    flatten(chrome.colorFill, set.bg),
  );
  text('Create button icon on its fill', chromeComponents?.Button?.defaultColor ?? '', createFill);
  // antd derives the hover colour and border from the primary hover, and the hover fill from the container.
  const createHoverColour =
    chromeButton.defaultHoverColor ?? chromeButton.colorPrimaryHover ?? chrome.colorPrimaryHover;
  const createHoverBorder =
    chromeButton.defaultHoverBorderColor ??
    chromeButton.colorPrimaryHover ??
    chrome.colorPrimaryHover;
  const createHoverFill = flatten(chromeButton.defaultHoverBg ?? chrome.colorBgContainer, set.bg);
  text('Create button icon on its fill when hovered', createHoverColour, createHoverFill);

  nonText('Chrome focus ring on chrome', chrome.colorPrimaryBorder, set.bg);
  nonText('Chrome marker on chrome', set.marker, set.bg);
  nonText('Header search border on chrome', chrome.colorBorder, set.bg);
  nonText('Create button border on chrome', chrome.colorBorder, set.bg);
  nonText(
    'Create button border on chrome when hovered',
    flatten(createHoverBorder, set.bg),
    set.bg,
  );
  nonText('Search border on chrome', flatten(set.fieldBorder, set.bg), set.bg);
  nonText(
    'Search border on its field',
    flatten(set.fieldBorder, flatten(set.field, set.bg)),
    flatten(set.field, set.bg),
  );
  nonText('Focus ring on chrome', set.textActive, set.bg);
  return pairs;
}

function buildPairs(scheme: ColorScheme, density: Density): Pair[] {
  const t = theme.getDesignToken(buildTheme(scheme, density));
  const components = buildTheme(scheme, density).components;
  const button = { ...components?.Button };
  const badge = { ...components?.Badge };
  const c = loomtiqTheme[scheme];
  const extras = extraCssVariables(scheme, density) as unknown as Record<string, string>;
  const pairs: Pair[] = [];
  const text = (name: string, foreground: string, background: string) =>
    pairs.push({ name, foreground, background, kind: 'text' });
  const nonText = (name: string, foreground: string, background: string) =>
    pairs.push({ name, foreground, background, kind: 'non-text' });

  text('Body on surface', t.colorText, c.surface);
  text('Body on canvas', t.colorText, c.canvas);
  text('Body on muted', t.colorText, c.muted);
  text('Body on selected row', t.colorText, c.primarySoft);
  text('Secondary on selected row', t.colorTextSecondary, c.primarySoft);
  text('Body on changed field', t.colorText, c.changedBg);
  text(
    'Warning text on changed fill',
    extras['--lq-color-changed-border'] ?? '',
    extras['--lq-color-changed-bg'] ?? '',
  );
  text('SP-T02 TC2 table header text on its fill', c.tableHeader.text, c.tableHeader.fill);
  text('Secondary on surface', t.colorTextSecondary, c.surface);
  text('Secondary on canvas', t.colorTextSecondary, c.canvas);
  text('Secondary on muted', t.colorTextSecondary, c.muted);
  text('Tertiary on canvas', t.colorTextTertiary, c.canvas);
  text('Placeholder on surface', t.colorTextPlaceholder, c.surface);
  text('Disabled text on surface', t.colorTextDisabled, c.surface);
  text('Disabled text on disabled fill', t.colorTextDisabled, t.colorBgContainerDisabled);
  text('Accent as text on surface', t.colorPrimaryText, c.surface);
  text('Accent as text on selected row', t.colorPrimaryText, c.primarySoft);
  text('Link on surface', t.colorLink, c.surface);
  text('Link on canvas', t.colorLink, c.canvas);
  text('Error text on surface', t.colorErrorText, c.surface);
  text('Error text on error fill', t.colorErrorText, c.negativeSoft);
  text('Success text on surface', t.colorSuccessText, c.surface);
  text('Success text on success fill', t.colorSuccessText, c.positiveSoft);
  text('Warning text on surface', t.colorWarningText, c.surface);
  text('Warning text on warning fill', t.colorWarningText, c.warningSoft);
  text('Info text on surface', t.colorInfoText, c.surface);
  text('Info text on info fill', t.colorInfoText, c.infoSoft);
  text('Text on tooltip', t.colorTextLightSolid, t.colorBgSpotlight);
  text('Secondary text on tooltip', c.chromeText, t.colorBgSpotlight);
  for (const [fillName, fill] of Object.entries(buttonFills)) {
    text(`Label on ${fillName} button`, '#FFFFFF', fill);
  }
  text('Tonal button label on its fill', t.colorPrimaryText, t.colorPrimaryBg);
  text('Tonal button label on its hover fill', t.colorPrimaryText, tonalButtonFills[scheme].hover);
  text(
    'Tonal button label on its pressed fill',
    t.colorPrimaryText,
    tonalButtonFills[scheme].pressed,
  );
  // A tile map tile is a soft fill with strong text, or a strong fill with surface text.
  for (const [name, tone] of Object.entries(c.tones)) {
    text(`KIT-11 TC4 ${name} tile text on its soft fill`, tone.strong, tone.soft);
    text(`KIT-11 TC4 ${name} solid tile text on its strong fill`, c.surface, tone.strong);
  }
  // A legend swatch is a square in the tile's fill with an edge, so a pale fill still shows.
  for (const [name, tone] of Object.entries(c.tones)) {
    nonText(`KIT-11 TC4 ${name} soft swatch edge on surface`, tone.strong, c.surface);
  }
  for (const [name, solid] of Object.entries(solidTones[scheme])) {
    nonText(`#1367 TC3 ${name} solid meter part on the surface`, solid, c.surface);
    nonText(`#1367 TC3 ${name} solid meter part on the track`, solid, c.muted);
  }
  nonText('KIT-11 TC4 Neutral soft swatch edge on surface', c.controlBorder, c.surface);
  nonText('KIT-11 TC4 Neutral strong swatch on surface', c.secondary, c.surface);
  text('KIT-11 TC4 Neutral tile text on its fill', c.secondary, c.muted);
  text('KIT-11 TC4 Solid neutral tile text on its fill', c.surface, c.secondary);
  // antd derives the default button's hover and pressed colours from the primary hover and active.
  const defaultHover = button.defaultHoverColor ?? button.colorPrimaryHover ?? t.colorPrimaryHover;
  const defaultActive =
    button.defaultActiveColor ?? button.colorPrimaryActive ?? t.colorPrimaryActive;
  text('Default button hover text', defaultHover, t.colorBgContainer);
  text('Default button pressed text', defaultActive, t.colorBgContainer);
  text('Badge count on its fill', t.colorTextLightSolid, badge.colorError ?? t.colorError);
  if (scheme === 'light') {
    // Light only. Dark status fills are too light for a white label, so screens show status as
    // text on the soft fill instead (DESIGN.md).
    text('Label on success fill', t.colorTextLightSolid, t.colorSuccess);
    text('Label on warning fill', t.colorTextLightSolid, t.colorWarning);
    text('Label on info fill', t.colorTextLightSolid, t.colorInfo);
  }

  // The shipped chrome is Ink; the other colour sets are held in their own block below.
  pairs.push(...chromePairs('ink', scheme, density));

  // Shell frame and sign-in page, from the `.lq-frame-*` and `.lq-sign-in*` rules in shell.css.
  text('Rail item on the light rail', c.text, c.canvas);
  text(
    'Current or hovered rail item on the light rail',
    c.primary,
    flatten(t.colorBgTextHover, c.canvas),
  );
  text('Status bar environment on the status bar', t.colorText, c.surface);
  text(
    'Status bar text on the status bar',
    extras['--lq-text-secondary'] ?? '',
    extras['--lq-surface'] ?? '',
  );
  text('Sign-in footer text on chrome', c.chromeText, c.chromeBg);
  text('Sign-in notice board text on chrome', c.chromeText, c.chromeBg);
  text('Sign-in board title, date and environment on chrome', c.chromeTextActive, c.chromeBg);
  text('Sign-in avatar initials on their fill', c.chromeBg, c.chromeMarker);
  text('Sign-in help line on the card', c.secondary, c.surface);
  text('Alert text on its error fill', t.colorText, flatten(t.colorErrorBg, c.surface));
  text('Alert text on its info fill', t.colorText, flatten(t.colorInfoBg, c.surface));
  text('Alert text on its success fill', t.colorText, flatten(t.colorSuccessBg, c.surface));

  nonText('Control border on surface', t.colorBorder, c.surface);
  nonText('Control border on canvas', t.colorBorder, c.canvas);
  nonText('Focus ring on surface', t.colorPrimaryText, c.surface);
  nonText('Focus ring on canvas', t.colorPrimaryText, c.canvas);
  nonText('Focus ring on muted', t.colorPrimaryText, c.muted);
  nonText(
    'Default button hover border',
    button.defaultHoverBorderColor ?? button.colorPrimaryHover ?? t.colorPrimaryHover,
    t.colorBgContainer,
  );
  nonText(
    'Default button pressed border',
    button.defaultActiveBorderColor ?? button.colorPrimaryActive ?? t.colorPrimaryActive,
    t.colorBgContainer,
  );
  // A disabled danger button (DisabledReason danger) is drawn in --lq-negative on --lq-surface.
  text(
    'KIT-14 TC3 Disabled danger label on surface',
    extras['--lq-negative'] ?? '',
    extras['--lq-surface'] ?? '',
  );
  nonText(
    'KIT-14 TC3 Disabled danger edge on surface',
    extras['--lq-negative'] ?? '',
    extras['--lq-surface'] ?? '',
  );
  nonText('Invalid field border on surface', extras['--lq-negative'] ?? '', c.surface);
  nonText('Changed border on changed field', c.changedBorder, c.changedBg);
  nonText('Current rail marker on the light rail', c.primary, c.canvas);
  nonText('Status dot on the status bar', t.colorSuccessText, c.surface);
  nonText('Alert icon on its error fill', t.colorError, flatten(t.colorErrorBg, c.surface));
  nonText('Alert icon on its info fill', t.colorInfo, flatten(t.colorInfoBg, c.surface));
  nonText('Alert icon on its success fill', t.colorSuccess, flatten(t.colorSuccessBg, c.surface));
  // A status shape is drawn in the chip's text colour, on the chip's fill.
  for (const tone of ['Success', 'Warning', 'Error', 'Info', 'Primary'] as const) {
    nonText(
      `#555 TC2 ${tone} status shape on its chip fill`,
      t[`color${tone}Text`],
      flatten(t[`color${tone}Bg`], c.surface),
    );
  }
  nonText(
    '#555 TC2 Neutral status shape on its chip fill',
    t.colorText,
    flatten(t.colorFillTertiary, c.surface),
  );

  // The decorative divider is not a control boundary. It is the only pair allowed under 3:1.
  pairs.push({
    name: 'Decorative divider on surface',
    foreground: t.colorBorderSecondary,
    background: c.surface,
    kind: 'decorative',
  });
  // The C1–C3 canvas pages.
  const alert = { ...components?.Alert };
  const tooltip = { ...components?.Tooltip };
  const segmented = { ...components?.Segmented };
  text(
    'Tooltip text on its fill',
    tooltip.colorTextLightSolid ?? '',
    tooltip.colorBgSpotlight ?? '',
  );
  text(
    'Toast text on the inverse surface',
    extras['--lq-color-inverse-text'] ?? '',
    extras['--lq-color-inverse'] ?? '',
  );
  text(
    'Toast secondary text on the inverse surface',
    extras['--lq-color-inverse-text-secondary'] ?? '',
    extras['--lq-color-inverse'] ?? '',
  );
  text('Outlined danger button text on surface', c.negative, c.surface);
  c.avatars.forEach((colour, i) => {
    text(`Initials on avatar ${i + 1}`, c.onAvatar, colour.solid);
  });
  for (const series of [1, 2, 3, 4, 5, 6]) {
    nonText(
      `#561 TC1 chart series ${series} on surface`,
      extras[`--lq-chart-series-${series}`] ?? '',
      c.surface,
    );
  }
  nonText('#544 TC3 neutral meter segment on the track', c.secondary, c.muted);
  nonText('#544 TC1 bar list bar on the track', c.primary, c.muted);
  nonText('#544 TC2 target line on the chart surface', c.warning, c.surface);
  text('#544 TC2 target label on the chart surface', c.warning, c.surface);
  text('Selected segment', segmented.itemSelectedColor ?? '', segmented.itemSelectedBg ?? '');
  text('Unselected segment', segmented.itemColor ?? '', segmented.trackBg ?? '');
  text('Body on an elevated popup', t.colorText, t.colorBgElevated);
  text('Secondary text on an elevated popup', t.colorTextSecondary, t.colorBgElevated);
  text(
    'Body on a hovered menu item',
    t.colorText,
    flatten(t.controlItemBgHover, t.colorBgElevated),
  );
  text('Body on a hovered row', t.colorText, c.hover);
  text('Secondary text on an inset fill', t.colorTextSecondary, c.inset);
  for (const tone of ['Info', 'Success', 'Warning', 'Error'] as const) {
    const fg = alert[`color${tone}`] ?? '';
    const bg = alert[`color${tone}Bg`] ?? '';
    text(`${tone} alert text on its fill`, fg, bg);
  }
  // A status chip at the end of an alert can match the alert's fill, so the colour antd paints its
  // text draws a 1px edge. Every chip tone meets 3:1 against every alert fill.
  const chipEdges = {
    success: t.colorSuccess,
    warning: t.colorWarning,
    error: t.colorError,
    info: t.colorInfo,
    primary: t.colorPrimaryText,
    neutral: t.colorText,
  };
  for (const alertTone of ['Success', 'Info', 'Warning', 'Error'] as const) {
    const alertFill = flatten(alert[`color${alertTone}Bg`] ?? '', c.surface);
    for (const [chip, edge] of Object.entries(chipEdges)) {
      nonText(
        `KIT-12b TC3 ${chip} status chip edge on the ${alertTone.toLowerCase()} alert fill`,
        edge,
        alertFill,
      );
    }
  }
  nonText('Switch off track on surface', components?.Switch?.colorTextQuaternary ?? '', c.surface);
  nonText('Field focus ring on surface', c.primary, c.surface);
  const header = c.tableHeader;
  nonText('KIT-12a TC3 table header focus ring on its fill', header.text, header.fill);
  text('KIT-12a TC3 table header text on a hovered or sorted header', header.text, header.active);
  nonText('KIT-12a TC3 table header idle sort arrow on its fill', header.idle, header.fill);
  nonText(
    'KIT-12a TC3 table header idle sort arrow on a sorted header',
    header.idle,
    header.active,
  );
  nonText('KIT-12a TC3 table header focus ring on a sorted header', header.text, header.active);
  nonText('KIT-12a TC3 table header checked box on its fill', header.text, header.fill);
  nonText('KIT-12a TC3 table header checkmark on the checked box', header.fill, header.text);
  nonText('KIT-12a TC3 table header column resize handle on its fill', header.idle, header.fill);
  text('KIT-12c TC4 error detail line on the tile surface', t.colorErrorText, t.colorBgContainer);
  text(
    'KIT-12c TC4 success detail line on the tile surface',
    t.colorSuccessText,
    t.colorBgContainer,
  );
  text('KIT-12d TC4 done pill label on its fill', t.colorSuccessText, t.colorSuccessBg);
  const tabs = { ...components?.Tabs };
  text('KIT-12e TC4 selected tab label on the surface', tabs.itemSelectedColor ?? '', c.surface);
  text('KIT-12e TC4 idle tab label on the surface', tabs.itemColor ?? '', c.surface);
  nonText('KIT-12e TC4 tab ink bar on the surface', tabs.inkBarColor ?? '', c.surface);
  // The access screens draw their tabs on the canvas.
  text('KIT-12e TC4 selected tab label on the canvas', tabs.itemSelectedColor ?? '', c.canvas);
  nonText('KIT-12e TC4 tab ink bar on the canvas', tabs.inkBarColor ?? '', c.canvas);
  return pairs;
}

function ratio(pair: Pair): number {
  return contrastRatio(flatten(pair.foreground, pair.background), pair.background);
}

afterEach(() => {
  cleanup();
});

describe.each(
  (['light', 'dark'] as const).flatMap((scheme) =>
    (['compact', 'spacious', 'floor'] as const).map((density) => [scheme, density] as const),
  ),
)('contrast contract (%s, %s)', (scheme, density) => {
  it('keeps text at 4.5:1 and non-text at 3:1, with one decorative exception', () => {
    const pairs = buildPairs(scheme, density);
    const underThree = pairs.filter((pair) => !(ratio(pair) >= 3));
    expect(underThree.map((pair) => pair.name)).toEqual(['Decorative divider on surface']);
    for (const pair of pairs) {
      if (pair.kind === 'text') {
        expect(ratio(pair), pair.name).toBeGreaterThanOrEqual(4.5);
      }
      if (pair.kind === 'non-text') {
        expect(ratio(pair), pair.name).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe.each(chromeColourIds)('chrome set %s', (colour) => {
  it.each(['light', 'dark'] as const)(
    'keeps text at 4.5:1 and non-text at 3:1 in the %s scheme',
    (scheme) => {
      for (const pair of chromePairs(colour, scheme, 'compact')) {
        expect.soft(ratio(pair), pair.name).toBeGreaterThanOrEqual(pair.kind === 'text' ? 4.5 : 3);
      }
    },
  );
});
