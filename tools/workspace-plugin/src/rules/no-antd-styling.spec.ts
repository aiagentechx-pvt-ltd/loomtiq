import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import rule, { antdStylingIn } from './no-antd-styling.mjs';

const tester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    ecmaVersion: 2022,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

tester.run('loomtiq/no-antd-styling', rule, {
  valid: [
    { filename: 'src/keys.ts', code: "export const key = 'sk-ant-very-secret';" },
    { filename: 'src/scope.ts', code: "export const note = 'tenant-owned row';" },
    {
      filename: 'src/dom.ts',
      code: "export const row = (root: Element) => root.querySelector('.lq-row');",
    },
    {
      filename: 'src/field.tsx',
      code: 'export const field = <div className="lq-field-invalid" />;',
    },
  ],
  invalid: [
    {
      filename: 'src/screen.tsx',
      code: 'export const button = <button className="ant-btn" />;',
      errors: [{ messageId: 'antdStyling' }],
    },
    {
      filename: 'src/screen.spec.tsx',
      code: "export const select = (root: Element) => root.querySelector('.ant-select');",
      errors: [{ messageId: 'antdStyling' }],
    },
    {
      filename: 'src/style.ts',
      code: 'export const css = (width: number) => `.screen { width: ${width}px; color: var(--ant-color-text); }`;',
      errors: [{ messageId: 'antdStyling' }],
    },
  ],
});

/** Folders that wrap Ant Design and may style it. */
const WRAPPERS = ['platform/ui/', 'platform/schema/'];

describe('stylesheets outside the antd wrappers', () => {
  it('use no Ant Design class names or variables', () => {
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    const sheets = execFileSync('git', ['ls-files', '*.css', '*.scss', '*.less'], {
      cwd: root,
      encoding: 'utf8',
    })
      .split('\n')
      .filter((file) => file.length > 0 && !WRAPPERS.some((folder) => file.startsWith(folder)));
    const offenders = sheets.filter((file) =>
      antdStylingIn(readFileSync(join(root, file), 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('would catch an override', () => {
    expect(antdStylingIn('.screen .ant-select-selector { border: 0; }')).toBe(true);
    expect(antdStylingIn('.screen { color: var(--ant-color-text); }')).toBe(true);
    expect(antdStylingIn('.lq-tenant-badge { color: var(--lq-color-text); }')).toBe(false);
  });
});
