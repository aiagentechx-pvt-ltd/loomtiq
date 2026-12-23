import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const composeFile = join(__dirname, '../../../../compose.yaml');
const projectName = `loomtiq-local-database-${process.pid}`;
// The developer's own database, or the CI service, already holds port 5432.
const withoutPublishedPort = 'services: { postgres: { ports: !override [] } }';

function compose(...args: string[]): void {
  execFileSync('docker', ['compose', '-p', projectName, '-f', composeFile, '-f', '-', ...args], {
    encoding: 'utf8',
    input: withoutPublishedPort,
    stdio: 'pipe',
  });
}

function startDatabase(): void {
  compose('up', '-d', '--wait', 'postgres');
}

function runInDatabase(...command: string[]): void {
  compose('exec', '-T', 'postgres', ...command);
}

describe('the local database of compose.yaml', () => {
  afterEach(() => {
    compose('down', '--volumes');
  });

  it('#1034 TC1 becomes healthy on a new volume, with the product and iam databases', () => {
    startDatabase();

    runInDatabase('psql', '-U', 'loomtiq', '-d', 'loomtiq', '-c', '\\conninfo');
    runInDatabase('psql', '-U', 'iam', '-d', 'iam', '-c', '\\conninfo');
  });

  it('#1034 TC2 keeps its data when the container is removed and started again', () => {
    startDatabase();
    runInDatabase('createdb', '-U', 'loomtiq', 'kept');

    compose('down');
    startDatabase();

    runInDatabase('psql', '-U', 'loomtiq', '-d', 'kept', '-c', '\\conninfo');
  });
});
