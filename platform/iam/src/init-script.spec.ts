import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const scriptPath = join(__dirname, '..', 'docker', 'init-iam.sh');

describe('#137 TC1 init-iam.sh', () => {
  it('holds no literal password and passes the password as a psql variable', () => {
    const script = readFileSync(scriptPath, 'utf8');
    expect(script).not.toMatch(/PASSWORD\s+'/);
    expect(script).toContain('IAM_DB_PASSWORD');
    expect(script).toContain(":'iam_password'");
  });
});

// The script is bash with a stub psql; a Windows developer machine has no reliable bash on PATH. CI runs Linux.
const describeOnLinux = process.platform === 'win32' ? describe.skip : describe;

describeOnLinux('#137 TC2 init-iam.sh', () => {
  it('stops and names IAM_DB_PASSWORD when it is unset, before psql runs', () => {
    const stubDirectory = mkdtempSync(join(tmpdir(), 'init-iam-'));
    const calledMarker = join(stubDirectory, 'psql-called');
    writeFileSync(join(stubDirectory, 'psql'), `#!/bin/sh\ntouch "${calledMarker}"\n`, {
      mode: 0o755,
    });
    try {
      const { IAM_DB_PASSWORD: _ignored, ...inheritedEnv } = process.env;
      const result = spawnSync('bash', [scriptPath], {
        encoding: 'utf8',
        env: {
          ...inheritedEnv,
          PATH: `${stubDirectory}${delimiter}${process.env.PATH ?? ''}`,
          POSTGRES_USER: 'loomtiq',
          POSTGRES_DB: 'loomtiq',
        },
      });
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('IAM_DB_PASSWORD');
      expect(existsSync(calledMarker)).toBe(false);
    } finally {
      rmSync(stubDirectory, { recursive: true, force: true });
    }
  });
});
