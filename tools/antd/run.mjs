// Runs @ant-design/cli at the antd version in the root package.json, so the
// CLI, the MCP server and the agent skill all answer for the installed antd.
// The antd dependency is the only pin; this file reads it and never repeats it.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function antdVersion(pkg) {
  const version = pkg?.dependencies?.antd;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error('antd must be pinned to an exact version');
  }
  return version;
}

export function cliArgs(argv, version) {
  const args = ['dlx', `@ant-design/cli@${version}`, ...argv];
  if (argv[0] === 'mcp' && !argv.includes('--version')) args.push('--version', version);
  return args;
}

// prefer-offline lets a cached CLI run after pnpm's 24-hour dlx cache window. pnpm dlx refuses
// it as a flag, so it goes in as the setting.
export function cliEnv(env) {
  return { ...env, npm_config_prefer_offline: 'true' };
}

// cmd.exe acts on these even inside double quotes, so an argument could start a command.
const cmdMetacharacters = /[&|<>^%"!()\r\n]/;

export function assertShellSafe(args) {
  const unsafe = args.find((arg) => cmdMetacharacters.test(arg));
  if (unsafe !== undefined) {
    throw new Error(`This argument cannot be passed through cmd.exe: ${JSON.stringify(unsafe)}`);
  }
  return args;
}

// Under `pnpm antd`, pnpm names itself in npm_execpath and runs without a shell. The
// `.mcp.json` server starts this file with plain node; on Windows only cmd.exe finds pnpm.cmd.
// The local gate (tools/local-gate) starts pnpm through this too.
export function spawnPlan(args, { platform, execPath, npmExecPath }) {
  if (npmExecPath) {
    return /\.[cm]?js$/i.test(npmExecPath)
      ? { command: execPath, args: [npmExecPath, ...args], shell: false }
      : { command: npmExecPath, args, shell: false };
  }
  if (platform === 'win32') {
    const line = assertShellSafe(args).map((arg) => (/^[^\s]+$/.test(arg) ? arg : `"${arg}"`));
    return { command: ['pnpm', ...line].join(' '), args: [], shell: true };
  }
  return { command: 'pnpm', args, shell: false };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pkg = JSON.parse(
    readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'),
  );
  const plan = spawnPlan(cliArgs(process.argv.slice(2), antdVersion(pkg)), {
    platform: process.platform,
    execPath: process.execPath,
    npmExecPath: process.env.npm_execpath,
  });
  const child = spawn(plan.command, plan.args, {
    stdio: 'inherit',
    shell: plan.shell,
    env: cliEnv(process.env),
  });
  child.on('exit', (code) => process.exit(code ?? 1));
}
