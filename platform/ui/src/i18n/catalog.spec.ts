import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { en, type MessageKey } from './en';
import { translate } from './translate';
import {
  en as catalogueEn,
  translate as catalogueTranslate,
  type MessageKey as CatalogueMessageKey,
} from '@loomtiq/i18n';
import {
  en as shellEn,
  translate as shellTranslate,
  type MessageKey as ShellMessageKey,
} from '../shell/entry';
import { en as uiEn, translate as uiTranslate, type MessageKey as UiMessageKey } from '../index';

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      return files(path);
    }
    if (path.endsWith('.spec.ts') || path.endsWith('.spec.tsx')) {
      return [];
    }
    if (path.endsWith('.ts') || path.endsWith('.tsx')) {
      return [path];
    }
    return [];
  });
}

describe('message catalog', () => {
  it('F01a TC1 ui and shell re-exports match the catalogue package', () => {
    expect(uiEn).toBe(catalogueEn);
    expect(shellEn).toBe(catalogueEn);
    expect(en).toBe(catalogueEn);
    expect(uiTranslate).toBe(catalogueTranslate);
    expect(shellTranslate).toBe(catalogueTranslate);
    expect(translate).toBe(catalogueTranslate);

    const sameKey: MessageKey = 'shell.skip';
    const uiKey: UiMessageKey = sameKey;
    const catalogueKey: CatalogueMessageKey = sameKey;
    const shellKey: ShellMessageKey = sameKey;
    expect(uiKey).toBe(catalogueKey);
    expect(shellKey).toBe(catalogueKey);
    expect(catalogueEn[sameKey]).toBe('Skip to content');
  });

  it('#542 TC1 sign-in, workforce and plan text never calls the product an ERP', () => {
    const productText = Object.entries(en).filter(([key]) =>
      /^(shell|workforce|access\.plan)\./.test(key),
    );
    const saysErp = productText.filter(([, text]) => /\bERP\b/.test(text)).map(([key]) => key);
    expect(saysErp).toEqual([]);
  });

  it('resolves every key the source asks for', () => {
    const keys = new Set<string>();
    for (const file of files(srcRoot)) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/['"]([a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9]+){1,})['"]/g)) {
        const key = match[1];
        if (
          key &&
          (key.startsWith('shell.') ||
            key.startsWith('nav.') ||
            key.startsWith('list.') ||
            key.startsWith('form.') ||
            key.startsWith('conflict.') ||
            key.startsWith('audit.') ||
            key.startsWith('theme.') ||
            key.startsWith('grid.') ||
            key.startsWith('page.') ||
            key.startsWith('status.') ||
            key.startsWith('action.') ||
            key.startsWith('reportFilters.'))
        ) {
          keys.add(key);
        }
      }
    }
    const missing = [...keys].filter((key) => !(key in en));
    expect(missing).toEqual([]);
  });

  it('keeps user-visible copy out of component and story literals', () => {
    const offenders: string[] = [];
    const attribute =
      /(?:aria-label|aria-placeholder|placeholder|title|alt)=["']([^"']*[A-Za-z][^"']*)["']/;
    const jsxText = />([^<{=}]*[A-Za-z][^<{=}]*)<\//;
    for (const file of files(srcRoot)) {
      if (!file.endsWith('.tsx')) {
        continue;
      }
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, index) => {
        if (
          line.trim().startsWith('//') ||
          line.trim().startsWith('*') ||
          line.includes('import ')
        ) {
          return;
        }
        if (attribute.test(line) || jsxText.test(line)) {
          offenders.push(`${file}:${index + 1}:${line.trim()}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });

  it('types the english catalog as the only layer', () => {
    const key: MessageKey = 'shell.skip';
    expect(en[key]).toBe('Skip to content');
  });
});
