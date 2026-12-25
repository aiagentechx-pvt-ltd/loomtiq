import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function targetsOf(projectFolder: string): string[] {
  const project = JSON.parse(readFileSync(join(projectFolder, 'project.json'), 'utf8')) as {
    targets: Record<string, unknown>;
  };
  return Object.keys(project.targets);
}

const moduleFolder = process.cwd();

describe('production project targets', () => {
  it('#1484 TC6 can generate migrations and run integration tests', () => {
    expect(targetsOf(moduleFolder)).toEqual(
      expect.arrayContaining(['db:generate', 'integration-test']),
    );
  });

  it('#1484 TC6 has its migrations checked with those of every module', () => {
    // One check covers every module: it finds this one by its infra/migration.json.
    expect(targetsOf(join(moduleFolder, '../../platform/db'))).toContain('migrate-check');
    const registration: unknown = JSON.parse(
      readFileSync(join(moduleFolder, 'infra/migration.json'), 'utf8'),
    );
    expect(registration).toMatchObject({ module: 'production', schema: 'production' });
  });
});
