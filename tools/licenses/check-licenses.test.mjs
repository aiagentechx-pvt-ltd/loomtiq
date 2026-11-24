import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLicenses, isAllowed } from './check-licenses.mjs';

const allowed = ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'MPL-2.0', 'MIT/X11'];

test('a listed identifier is allowed and an unlisted one is not', () => {
  assert.equal(isAllowed('MIT', allowed), true);
  assert.equal(isAllowed('MIT/X11', allowed), true);
  assert.equal(isAllowed('GPL-3.0-only', allowed), false);
  assert.equal(isAllowed('AGPL-3.0-or-later', allowed), false);
});

test('OR needs one side and AND needs both', () => {
  assert.equal(isAllowed('(MIT OR GPL-3.0-or-later)', allowed), true);
  assert.equal(isAllowed('(Apache-2.0 AND BSD-3-Clause)', allowed), true);
  assert.equal(isAllowed('(MIT AND GPL-2.0-only)', allowed), false);
  assert.equal(isAllowed('GPL-2.0-only OR SSPL-1.0', allowed), false);
});

test('AND binds tighter than OR', () => {
  // MIT OR (GPL AND Apache): MIT alone satisfies it.
  assert.equal(isAllowed('MIT OR GPL-2.0-only AND Apache-2.0', allowed), true);
  // (GPL OR MIT) AND SSPL would fail, but as written it reads GPL OR (MIT AND SSPL).
  assert.equal(isAllowed('GPL-2.0-only OR MIT AND SSPL-1.0', allowed), false);
});

test('a WITH exception must be listed as written', () => {
  assert.equal(isAllowed('GPL-2.0-only WITH Classpath-exception-2.0', allowed), false);
  assert.equal(
    isAllowed('GPL-2.0-only WITH Classpath-exception-2.0', [
      ...allowed,
      'GPL-2.0-only WITH Classpath-exception-2.0',
    ]),
    true,
  );
});

test('missing, unknown and malformed licences are not allowed', () => {
  for (const value of [
    undefined,
    '',
    '   ',
    'Unknown',
    'UNLICENSED',
    '(MIT',
    'MIT OR',
    'OR MIT',
    'MIT )',
  ]) {
    assert.equal(isAllowed(value, allowed), false, String(value));
  }
});

test('checkLicenses reports violations, honours exact-version exceptions, and finds stale ones', () => {
  const listing = {
    MIT: [{ name: 'left-pad', versions: ['1.3.0'] }],
    'GPL-3.0-only': [{ name: 'copyleft-lib', versions: ['2.0.0'] }],
    Unknown: [{ name: 'buffers', versions: ['0.1.1', '0.2.0'] }],
  };
  const policy = {
    allowed,
    exceptions: { 'buffers@0.1.1': 'reason', 'gone@1.0.0': 'reason' },
  };
  const { violations, staleExceptions } = checkLicenses(listing, policy);
  assert.deepEqual(violations, [
    { id: 'copyleft-lib@2.0.0', licence: 'GPL-3.0-only' },
    { id: 'buffers@0.2.0', licence: 'Unknown' },
  ]);
  assert.deepEqual(staleExceptions, ['gone@1.0.0']);
});
