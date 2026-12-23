import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commonSteps, runUntilFailure, projectsToIntegrationTest } from './run.mjs';

const names = (steps) => steps.map((step) => step.name);

const projects = [
  { name: 'core-quality', root: 'core/quality', hasIntegrationTests: true },
  { name: 'core-quality-ui', root: 'core/quality/ui', hasIntegrationTests: false },
  { name: 'platform-db', root: 'platform/db', hasIntegrationTests: true },
];

test('#165 the steps run in the order of AGENTS.md', () => {
  assert.deepEqual(names(commonSteps({ hasDocker: true })), [
    'git fetch origin',
    'pnpm lint:local',
    'pnpm typecheck:local',
    'pnpm test:local',
    'pnpm build:local',
    'pnpm db:up',
    'pnpm db:migrate',
    'pnpm db:migrate:check',
    'pnpm db:rls:check',
  ]);
});

test('#165 without Docker the native database is set up instead', () => {
  const steps = names(commonSteps({ hasDocker: false }));
  assert.ok(steps.includes('pnpm db:setup:native'));
  assert.ok(!steps.includes('pnpm db:up'));
});

test('#165 git runs without a shell', () => {
  const [fetch] = commonSteps({ hasDocker: true });
  assert.equal(fetch.command, 'git');
  assert.equal(fetch.shell, false);
});

test('#165 the gate stops at the first failure and names it', () => {
  const ran = [];
  const run = (step) => {
    ran.push(step.name);
    return step.name === 'typecheck' ? 1 : 0;
  };
  const failed = runUntilFailure([{ name: 'lint' }, { name: 'typecheck' }, { name: 'test' }], run);
  assert.equal(failed.name, 'typecheck');
  assert.deepEqual(ran, ['lint', 'typecheck']);
});

test('#165 a step that did not start is a failure', () => {
  assert.equal(runUntilFailure([{ name: 'lint' }], () => null).name, 'lint');
});

test('#165 only a project whose own files changed runs its integration tests', () => {
  assert.deepEqual(projectsToIntegrationTest(['core/quality/domain/lot.ts'], projects), [
    'core-quality',
  ]);
});

test('#165 a screen change does not run the integration tests of the module around it', () => {
  assert.deepEqual(projectsToIntegrationTest(['core/quality/ui/screen.tsx'], projects), []);
});

test('#165 a file outside every project runs no integration tests', () => {
  assert.deepEqual(projectsToIntegrationTest(['AGENTS.md', 'core/quality-notes.md'], projects), []);
});
