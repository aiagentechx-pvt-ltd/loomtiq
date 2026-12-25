import { spawnSync } from 'node:child_process';

const peerModules = ['master-data', 'inventory', 'quality', 'org'];

/** What `git grep` exits with when nothing matches. A search that fails exits higher. */
const NOTHING_FOUND = 1;

/** The matching lines, each after its file. The paths count from core/purchasing, where the tests run. */
function linesMatching(pattern: string, paths: readonly string[]): string[] {
  const search = spawnSync(
    'git',
    ['grep', '--untracked', '--no-line-number', '--no-column', '-E', pattern, '--', ...paths],
    { encoding: 'utf8' },
  );
  if (search.status === null || search.status > NOTHING_FOUND) {
    throw new Error(`git grep for ${pattern} failed: ${search.stderr}`);
  }
  const lines = search.stdout.split('\n').filter((line) => line !== '');
  // Without the indentation, so that moving a line in or out does not fail a test.
  return lines.map((line) => line.replace(/:\s+/, ': '));
}

describe('purchasing module boundary', () => {
  it('PUR-T03 TC7, #1879 TC1 imports no peer module in its server source', () => {
    const pattern = `@loomtiq/(${peerModules.join('|')})`;

    expect(linesMatching(pattern, ['.', ':!ui', ':!tests', ':!*.md'])).toEqual([]);
  });

  it('#20, #1879 TC1 the screens read the browser clock only in the places listed here', () => {
    // Memory adapters and samples are left out: they are not screens.
    const clockReads = linesMatching('new Date[(]|Date[.]now[(]', [
      'ui',
      ':!ui/memory-*.ts',
      ':!ui/*sample.ts',
      ':!*.spec.ts',
    ]);

    // Allowed: the day a gate pass or a weighing is sent, and instants (draft saved, unloading timer).
    // The business date of a goods receipt comes from the server: never add a line for it here.
    expect(clockReads).toEqual([
      'ui/gate-pass-issue-form.tsx: businessDate: branchPlainDate(new Date(), timeZone),',
      'ui/receiving-actions-logic.ts: handles.setSavedAt(new Date().toISOString());',
      'ui/receiving-actions-logic.ts: handles.setSavedAt(new Date().toISOString());',
      'ui/use-unloading-timer.ts: const [nowMs, setNowMs] = useState(() => Date.now());',
      'ui/use-unloading-timer.ts: setNowMs(Date.now());',
      'ui/use-unloading-timer.ts: const tick = setInterval(() => setNowMs(Date.now()), MILLISECONDS_PER_SECOND);',
      'ui/use-weigh-package.ts: businessDate: branchPlainDate(new Date(), timeZone),',
    ]);
  });
});
