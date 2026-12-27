import { restClosurePackSchema } from '@loomtiq/purchasing';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PACKS_ROOT } from './edition';

const REPO_ROOT = dirname(PACKS_ROOT);
const REST_CLOSURE_FILE = 'purchasing/rest-closure.json';
const REST_REASON_CODES = [
  'supplier_will_not_deliver',
  'buyer_cancelled',
  'delivered_elsewhere',
] as const;
const REST_REASON_WORDS = {
  supplier_will_not_deliver: 'The supplier will not deliver the rest',
  buyer_cancelled: 'The buyer cancelled the rest',
  delivered_elsewhere: 'Delivered another way',
} as const;

const packs = [
  { id: 'apparel', previousVersion: '0.14.0', nextVersion: '0.15.0' },
  { id: 'paints', previousVersion: '0.7.0', nextVersion: '0.8.0' },
] as const;

function wordOf(code: string): string {
  if (code === 'supplier_will_not_deliver') {
    return REST_REASON_WORDS.supplier_will_not_deliver;
  }
  if (code === 'buyer_cancelled') {
    return REST_REASON_WORDS.buyer_cancelled;
  }
  if (code === 'delivered_elsewhere') {
    return REST_REASON_WORDS.delivered_elsewhere;
  }
  throw new Error(`Unknown rest reason "${code}".`);
}

function packRoot(id: string): string {
  return join(PACKS_ROOT, 'industry', id);
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function restClosureOf(id: string) {
  return restClosurePackSchema.parse(readJson(join(packRoot(id), REST_CLOSURE_FILE)));
}

function englishMessagesOf(id: string): Record<string, string> {
  const messages = readJson(join(packRoot(id), 'i18n/en.json'));
  if (typeof messages !== 'object' || messages === null || Array.isArray(messages)) {
    throw new Error(`The ${id} English catalogue is not a map of words.`);
  }
  return Object.fromEntries(
    Object.entries(messages).flatMap(([key, word]) =>
      typeof word === 'string' ? [[key, word]] : [],
    ),
  );
}

describe('rest closure pack data', () => {
  it.each(packs)(
    '#2099 TC1 parses $id rest-closure.json with the rest-closure topic schema',
    ({ id }) => {
      expect(
        restClosurePackSchema.safeParse(readJson(join(packRoot(id), REST_CLOSURE_FILE))).success,
      ).toBe(true);
    },
  );

  it.each(packs)('#2099 TC2 gives every $id rest reason an English word', ({ id }) => {
    const messages = englishMessagesOf(id);
    for (const reason of restClosureOf(id).reasons) {
      expect(messages[reason.messageKey]).toBe(wordOf(reason.code));
    }
  });

  it('#2099 TC3 uses the same three reason codes in both packs', () => {
    expect(restClosureOf('apparel').reasons.map(({ code }) => code)).toEqual([
      ...REST_REASON_CODES,
    ]);
    expect(restClosureOf('paints').reasons.map(({ code }) => code)).toEqual([...REST_REASON_CODES]);
  });

  it('#2099 TC4 passes the pack check on both packs', () => {
    const output = execFileSync('node', ['tools/packs/check-packs.mjs'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    expect(output).toContain('Pack check passed.');
  }, 30_000);

  it.each(packs)(
    '#2099 TC5 raises the $id pack version and names rest-closure.json in the changelog',
    ({ id, previousVersion, nextVersion }) => {
      const manifest = readJson(join(packRoot(id), 'pack.json'));
      if (typeof manifest !== 'object' || manifest === null || !('version' in manifest)) {
        throw new Error(`The ${id} pack manifest has no version.`);
      }
      const { version } = manifest;
      if (typeof version !== 'string') {
        throw new Error(`The ${id} pack version is not text.`);
      }
      const changelog = readFileSync(join(packRoot(id), 'CHANGELOG.md'), 'utf8');
      expect(version).toBe(nextVersion);
      expect(version > previousVersion).toBe(true);
      expect(changelog).toContain(nextVersion);
      expect(changelog).toContain('rest-closure.json');
    },
  );
});
