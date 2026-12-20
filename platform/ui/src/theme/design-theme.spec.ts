import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { theme } from 'antd';
import { describe, expect, it } from 'vitest';
import { LAYOUT_STORAGE_KEY, loadLayout } from '../shell/layout/storage';
import {
  chromeSet,
  fontFamily,
  loomtiqTheme,
  tableHeader,
  type ChromeColour,
} from './palette';
import { buildTheme } from './themes';

const here = dirname(fileURLToPath(import.meta.url));
const signInBrandPanel = readFileSync(
  join(here, '../../../iam/src/sign-in-brand-panel.ts'),
  'utf8',
);

/** Pulls a `--lq-*` assignment from the sign-in brand panel's light `:root` block. */
function signInVar(name: string): string {
  const root = signInBrandPanel.match(/:root \{([\s\S]*?)\n    \}/)?.[1] ?? '';
  const match = root.match(new RegExp(`${name}:\\s*([^;]+);`));
  if (!match?.[1]) {
    throw new Error(`Sign-in brand panel is missing ${name}`);
  }
  return match[1].trim();
}

describe('design theme (T03)', () => {
  it('matches the design light table (TC1), with listed deviations', () => {
    const light = loomtiqTheme.light;
    expect(light.canvas.toLowerCase()).toBe('#fafafa');
    expect(light.surface.toLowerCase()).toBe('#ffffff');
    expect(light.text.toLowerCase()).toBe('#283739');
    expect(light.secondary.toLowerCase()).toBe('#58696c');
    expect(light.border.toLowerCase()).toBe('#e4e4e4');
    // † control border darkened for 3:1 (DESIGN.md)
    expect(light.controlBorder.toLowerCase()).toBe('#7c8e90');
    // † primary is design link (DESIGN.md); design button #2580a5 fails rail/button contrast
    expect(light.primary.toLowerCase()).toBe('#146f7e');
    expect(light.link.toLowerCase()).toBe('#1b6688');
    expect(light.linkHover.toLowerCase()).toBe('#0e4a64');
    expect(light.positive.toLowerCase()).toBe('#16634f');
    expect(light.positiveSoft.toLowerCase()).toBe('#eafbf5');
    expect(light.warning.toLowerCase()).toBe('#854416');
    expect(light.warningSoft.toLowerCase()).toBe('#fff3e9');
    expect(light.negative.toLowerCase()).toBe('#98343f');
    expect(light.negativeSoft.toLowerCase()).toBe('#fff0f0');
    expect(light.info.toLowerCase()).toBe('#2c6090');
    expect(light.infoSoft.toLowerCase()).toBe('#f0f6fc');
    expect(chromeSet('teal', 'light')).toMatchObject({
      bg: '#034F63',
      hover: '#04627A',
      marker: '#7FD8F0',
    });
    expect(tableHeader.light.toLowerCase()).toBe('#00789b');
    expect(tableHeader.dark.toLowerCase()).toBe('#0b5a70');
    expect(light.tones.indigo.strong.toLowerCase()).toBe('#4d5f91');
    expect(light.tones.indigo.soft.toLowerCase()).toBe('#f0f3fa');
  });

  it('ships Nunito and the synced radius 8 for fields and cards (TC2)', () => {
    expect(fontFamily.startsWith('"Nunito')).toBe(true);
    const token = theme.getDesignToken(buildTheme('light', 'compact'));
    expect(token.fontFamily.startsWith('"Nunito')).toBe(true);
    expect(token.borderRadius).toBe(8);
    expect(token.borderRadiusLG).toBe(8);
  });

  it('keeps the sign-in brand panel readable against the kit tokens (TC6)', () => {
    // The IAM brand panel still holds the pre-sync canvas; Part A does not retune IAM.
    expect(signInVar('--lq-page').toLowerCase()).toBe('#f3f5f7');
    expect(signInVar('--lq-color-text-base')).toBeTruthy();
    expect(signInVar('--lq-color-primary')).toBeTruthy();
    expect(signInVar('--lq-brand-bg')).toBeTruthy();
  });

  it('still loads a saved layout that names an old chrome colour (TC7)', () => {
    const saved = JSON.stringify({
      config: { topColour: 'ink', railColour: 'graphite', nav: 'A' },
    });
    const storage = {
      getItem: (key: string) => (key === LAYOUT_STORAGE_KEY ? saved : null),
    };
    const { config } = loadLayout(storage);
    expect(config.topColour).toBe('ink' satisfies ChromeColour);
    expect(config.railColour).toBe('graphite');
  });
});
