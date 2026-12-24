import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ARCHIVES, GITLEAKS_VERSION, gitleaksProgram } from './gitleaks.mjs';

const WORKFLOW = readFileSync(
  join(import.meta.dirname, '..', '..', '.github', 'workflows', 'secret-scan.yml'),
  'utf8',
);

describe('the pinned gitleaks download', () => {
  let folder;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), 'lq-gitleaks-'));
  });

  after(() => rmSync(folder, { recursive: true, force: true }));

  it('#164 TC4 an archive with another checksum is refused, and nothing of it is kept', () => {
    const releaseFolder = join(folder, 'release');
    const cacheFolder = join(folder, 'cache');
    mkdirSync(releaseFolder);
    for (const archive of Object.values(ARCHIVES)) {
      writeFileSync(join(releaseFolder, archive.name), 'not the released archive');
    }
    const releaseUrl = pathToFileURL(releaseFolder).href;
    assert.throws(() => gitleaksProgram({ cacheFolder, releaseUrl }), /has sha256 .* expected/);
    const kept = readdirSync(cacheFolder, { recursive: true, withFileTypes: true });
    assert.deepEqual(
      kept.filter((entry) => entry.isFile()),
      [],
    );
  });

  it('#164 TC6 the pinned version and Linux checksum are the ones CI uses', () => {
    assert.match(WORKFLOW, new RegExp(`GITLEAKS_VERSION: ${RegExp.escape(GITLEAKS_VERSION)}\n`));
    assert.match(WORKFLOW, new RegExp(`GITLEAKS_SHA256: ${ARCHIVES['linux-x64'].sha256}\n`));
  });

  it('#164 the released archive is downloaded once', () => {
    const cacheFolder = join(folder, 'released');
    const program = gitleaksProgram({ cacheFolder });
    assert.ok(existsSync(program));
    assert.equal(gitleaksProgram({ cacheFolder, releaseUrl: 'file:///nowhere' }), program);
  });
});

describe('the secret scan in CI', () => {
  it('#1229 TC1 both scans ask git for merge changes, and stop when git refuses', () => {
    const scans = WORKFLOW.matchAll(/^ *(git log .*)\n *gitleaks git .*\n *(--log-opts=.*) \.$/gm);
    assert.deepEqual(
      Array.from(scans, ([, check, logOptions]) => [check, logOptions]),
      [
        [
          'git log --max-count=1 --diff-merges=remerge "${BASE}..${HEAD}" > /dev/null',
          '--log-opts="--diff-merges=remerge ${BASE}..${HEAD}"',
        ],
        [
          'git log --max-count=1 --diff-merges=remerge --full-history --all > /dev/null',
          '--log-opts="--diff-merges=remerge --full-history --all"',
        ],
      ],
    );
  });
});
