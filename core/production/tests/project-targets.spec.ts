import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function targetsOf(projectFolder: string): string[] {
  const project = JSON.parse(readFileSync(join(projectFolder, 'project.json'), 'utf8')) as {
    targets: Record<string, unknown>;
  };
  return Object.keys(project.targets);
}

describe('production project targets', () => {
  it('#1484 TC6 can generate migrations, run integration tests and have its migrations checked', () => {
    const moduleFolder = process.cwd();
    expect(targetsOf(moduleFolder)).toEqual(
      expect.arrayContaining(['db:generate', 'integration-test']),
    );
    // One check covers every module: it finds this one by its infra/migration.json.
    expect(targetsOf(join(moduleFolder, '../../platform/db'))).toContain('migrate-check');
    const registration = JSON.parse(
      readFileSync(join(moduleFolder, 'infra/migration.json'), 'utf8'),
    ) as unknown;
    expect(registration).toEqual({ module: 'production', schema: 'production' });
  });
});
