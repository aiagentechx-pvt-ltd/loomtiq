/**
 * The pinned gitleaks program for the pre-push hook. It is downloaded once per version from the
 * GitHub release, checked against the sum below before it is unpacked, and kept in the user's cache.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Keep it equal to GITLEAKS_VERSION in .github/workflows/secret-scan.yml (a test checks this). */
export const GITLEAKS_VERSION = '8.30.1';

const RELEASE_URL = `https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}`;
const DOWNLOAD_SECONDS = '120';

/** The archive for each platform, with its sha256 from the release's checksums file. */
export const ARCHIVES = {
  'linux-x64': {
    name: `gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz`,
    sha256: '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb',
  },
  'linux-arm64': {
    name: `gitleaks_${GITLEAKS_VERSION}_linux_arm64.tar.gz`,
    sha256: 'e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080',
  },
  'darwin-x64': {
    name: `gitleaks_${GITLEAKS_VERSION}_darwin_x64.tar.gz`,
    sha256: 'dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709',
  },
  'darwin-arm64': {
    name: `gitleaks_${GITLEAKS_VERSION}_darwin_arm64.tar.gz`,
    sha256: 'b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5',
  },
  'win32-x64': {
    name: `gitleaks_${GITLEAKS_VERSION}_windows_x64.zip`,
    sha256: 'd29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e',
  },
};

function userCacheFolder() {
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return process.env.LOCALAPPDATA;
  }
  return process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
}

function run(program, args) {
  const result = spawnSync(program, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    const reason = result.error?.message ?? result.stderr.trim();
    throw new Error(`${program} failed: ${reason}`);
  }
}

/** Windows has its own tar, which reads .zip files. The one Git Bash puts first does not. */
function tarProgram() {
  return process.platform === 'win32'
    ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';
}

function assertChecksum(file, archive) {
  const actual = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (actual !== archive.sha256) {
    throw new Error(`${archive.name} has sha256 ${actual}, expected ${archive.sha256}`);
  }
}

/** Downloads, checks and unpacks the archive. It throws when one of these fails, and then keeps nothing. */
function downloadProgram({ archive, releaseUrl, versionFolder, fileName }) {
  mkdirSync(versionFolder, { recursive: true });
  // Its own folder, then a rename: two pushes at once never see half a file.
  const workFolder = mkdtempSync(join(versionFolder, 'download-'));
  try {
    const archiveFile = join(workFolder, archive.name);
    // curl, because Node's fetch ignores the proxy settings of the machine.
    run('curl', [
      '-sSfL',
      '--max-time',
      DOWNLOAD_SECONDS,
      '-o',
      archiveFile,
      `${releaseUrl}/${archive.name}`,
    ]);
    assertChecksum(archiveFile, archive);
    run(tarProgram(), ['-xf', archiveFile, '-C', workFolder, fileName]);
    renameSync(join(workFolder, fileName), join(versionFolder, fileName));
  } finally {
    rmSync(workFolder, { recursive: true, force: true });
  }
}

/** The path of the gitleaks program. It is downloaded when the cache does not have this version. */
export function gitleaksProgram({
  cacheFolder = join(userCacheFolder(), 'loomtiq', 'gitleaks'),
  releaseUrl = RELEASE_URL,
} = {}) {
  const platform = `${process.platform}-${process.arch}`;
  const archive = ARCHIVES[platform];
  if (!archive) {
    throw new Error(`there is no pinned gitleaks for ${platform}`);
  }
  const fileName = process.platform === 'win32' ? 'gitleaks.exe' : 'gitleaks';
  const versionFolder = join(cacheFolder, `${GITLEAKS_VERSION}-${platform}`);
  const program = join(versionFolder, fileName);
  if (!existsSync(program)) {
    console.error(`Downloading gitleaks ${GITLEAKS_VERSION} (once for this version).`);
    downloadProgram({ archive, releaseUrl, versionFolder, fileName });
  }
  return program;
}
