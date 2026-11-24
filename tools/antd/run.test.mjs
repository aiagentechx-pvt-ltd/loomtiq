import assert from 'node:assert/strict';
import { test } from 'node:test';
import { antdVersion, assertShellSafe, cliArgs, cliEnv, spawnPlan } from './run.mjs';

test('a command is passed to the CLI pinned to the antd version', () => {
  assert.deepEqual(cliArgs(['info', 'Button'], '6.6.8'), [
    'dlx',
    '@ant-design/cli@6.6.8',
    'info',
    'Button',
  ]);
});

test('mcp gets the antd version once', () => {
  assert.deepEqual(cliArgs(['mcp'], '6.6.8'), [
    'dlx',
    '@ant-design/cli@6.6.8',
    'mcp',
    '--version',
    '6.6.8',
  ]);
  assert.deepEqual(cliArgs(['mcp', '--version', '6.6.8'], '6.6.8'), [
    'dlx',
    '@ant-design/cli@6.6.8',
    'mcp',
    '--version',
    '6.6.8',
  ]);
});

test('pnpm prefers its cache, so the CLI runs offline once fetched', () => {
  assert.deepEqual(cliEnv({ PATH: '/bin' }), { PATH: '/bin', npm_config_prefer_offline: 'true' });
});

test('antd must be pinned to an exact version', () => {
  assert.equal(antdVersion({ dependencies: { antd: '6.6.8' } }), '6.6.8');
  assert.throws(
    () => antdVersion({ dependencies: { antd: '^6.6.8' } }),
    /antd must be pinned to an exact version/,
  );
  assert.throws(() => antdVersion({ dependencies: {} }), /antd must be pinned to an exact version/);
});

test('an argument with a cmd.exe metacharacter is refused', () => {
  for (const character of ['&', '|', '<', '>', '^', '%', '"', '!', '(', ')', '\n', '\r']) {
    assert.throws(
      () => assertShellSafe(['doc', `Button ${character} calc`]),
      /cannot be passed through cmd\.exe/,
      JSON.stringify(character),
    );
  }
  assert.deepEqual(assertShellSafe(['info', 'Button', '--version', '6.6.8']), [
    'info',
    'Button',
    '--version',
    '6.6.8',
  ]);
});

test('under pnpm the CLI runs through pnpm itself, with no shell', () => {
  const args = ['dlx', '@ant-design/cli@6.6.8', 'doc', 'Button & calc'];
  assert.deepEqual(
    spawnPlan(args, {
      platform: 'win32',
      execPath: 'C:\\node\\node.exe',
      npmExecPath: 'C:\\pnpm\\bin\\pnpm.cjs',
    }),
    {
      command: 'C:\\node\\node.exe',
      args: ['C:\\pnpm\\bin\\pnpm.cjs', ...args],
      shell: false,
    },
  );
  assert.deepEqual(
    spawnPlan(args, {
      platform: 'win32',
      execPath: 'C:\\node\\node.exe',
      npmExecPath: 'C:\\pnpm\\pnpm.exe',
    }),
    { command: 'C:\\pnpm\\pnpm.exe', args, shell: false },
  );
});

test('without pnpm, Windows gets one checked command line and other systems no shell', () => {
  const args = ['dlx', '@ant-design/cli@6.6.8', 'mcp', '--version', '6.6.8'];
  assert.deepEqual(spawnPlan(args, { platform: 'win32', execPath: 'node' }), {
    command: 'pnpm dlx @ant-design/cli@6.6.8 mcp --version 6.6.8',
    args: [],
    shell: true,
  });
  assert.deepEqual(spawnPlan(['doc', 'Button group'], { platform: 'win32', execPath: 'node' }), {
    command: 'pnpm doc "Button group"',
    args: [],
    shell: true,
  });
  assert.throws(
    () => spawnPlan(['doc', 'Button & calc'], { platform: 'win32', execPath: 'node' }),
    /cannot be passed through cmd\.exe/,
  );
  assert.deepEqual(spawnPlan(args, { platform: 'linux', execPath: 'node' }), {
    command: 'pnpm',
    args,
    shell: false,
  });
});
