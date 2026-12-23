// The local gate in one command: `pnpm gate`. It runs every step of AGENTS.md in order, one at a
// time, and stops at the first failure. It takes no options, so no step can be skipped.
import { createProjectGraphAsync } from '@nx/devkit';
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnPlan } from '../antd/run.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const BASE = 'origin/main';
const INTEGRATION_TARGET = 'integration-test';
// git lists every changed path at once; the default 1 MiB would fail on a very large change.
const MAX_LIST_BYTES = 64 * 1024 * 1024;

// The antd launcher already knows how to start pnpm on Windows, where only cmd.exe finds pnpm.cmd.
function pnpmStep(...args) {
  const plan = spawnPlan(args, {
    platform: process.platform,
    execPath: process.execPath,
    npmExecPath: process.env.npm_execpath,
  });
  return { name: ['pnpm', ...args].join(' '), ...plan };
}

/** The steps every change needs, in the order of AGENTS.md. */
export function commonSteps({ hasDocker }) {
  return [
    { name: 'git fetch origin', command: 'git', args: ['fetch', 'origin'], shell: false },
    pnpmStep('lint:local'),
    pnpmStep('typecheck:local'),
    pnpmStep('test:local'),
    pnpmStep('build:local'),
    pnpmStep(hasDocker ? 'db:up' : 'db:setup:native'),
    pnpmStep('db:migrate'),
    pnpmStep('db:migrate:check'),
    pnpmStep('db:rls:check'),
  ];
}

function owns(project, file) {
  return file.startsWith(`${project.root}/`);
}

/**
 * The projects with integration tests whose own files changed. A file belongs to the innermost
 * project around it, so a change in `core/quality/ui` does not run the tests of `core/quality`.
 */
export function projectsToIntegrationTest(changedFiles, projects) {
  const innermostFirst = projects.toSorted((a, b) => b.root.length - a.root.length);
  const changed = new Set(
    changedFiles.map((file) => innermostFirst.find((project) => owns(project, file))),
  );
  return projects
    .filter((project) => changed.has(project) && project.hasIntegrationTests)
    .map((project) => project.name);
}

/** Runs the steps in order and returns the first one that failed, or null. */
export function runUntilFailure(steps, run) {
  for (const step of steps) {
    console.log(`\ngate: ${step.name}`);
    if (run(step) !== 0) {
      return step;
    }
  }
  return null;
}

function runStep({ name, command, args, shell }) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell });
  if (result.error) {
    console.error(`gate: ${name} did not start: ${result.error.message}`);
  }
  return result.status;
}

function git(...args) {
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: MAX_LIST_BYTES,
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.error?.message ?? result.stderr}`);
  }
  return result.stdout;
}

/** Every file the branch changed since it left main: committed, uncommitted and untracked. */
function listChangedFiles() {
  const forkPoint = git('merge-base', BASE, 'HEAD').trim();
  const listed = [
    git('diff', '--name-only', '--no-renames', '-z', forkPoint),
    git('ls-files', '--others', '--exclude-standard', '-z'),
  ];
  return listed.flatMap((paths) => paths.split('\0')).filter((path) => path !== '');
}

async function workspaceProjects() {
  const { nodes } = await createProjectGraphAsync();
  return Object.values(nodes).map(({ name, data: { root: projectRoot, targets } }) => ({
    name,
    root: projectRoot,
    hasIntegrationTests: targets?.[INTEGRATION_TARGET] !== undefined,
  }));
}

function dockerIsRunning() {
  return spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
}

function stopAt(step) {
  console.error(`\ngate: stopped at "${step.name}". Fix it, then run pnpm gate again.`);
  process.exit(1);
}

async function main() {
  if (process.argv.length > 2) {
    console.error('pnpm gate takes no options: it always runs every step.');
    process.exit(1);
  }
  const failedStep = runUntilFailure(commonSteps({ hasDocker: dockerIsRunning() }), runStep);
  if (failedStep !== null) {
    stopAt(failedStep);
  }

  const projects = projectsToIntegrationTest(listChangedFiles(), await workspaceProjects());
  if (projects.length === 0) {
    console.log('\ngate: no project with integration tests has changed files.');
  }
  const integrationSteps = projects.map((project) =>
    pnpmStep('exec', 'nx', 'run', `${project}:${INTEGRATION_TARGET}`, '--skip-nx-cache'),
  );
  const failedTests = runUntilFailure(integrationSteps, runStep);
  if (failedTests !== null) {
    stopAt(failedTests);
  }
  console.log('\ngate: every step passed.');
  // The project graph can leave a connection to the Nx daemon open.
  process.exit(0);
}

// The real path: in a clone opened through a link, the plain one would never match, and the gate
// would pass without running a step.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  await main();
}
