import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const composeFile = join(__dirname, '../../../../compose.yaml');
const projectName = `loomtiq-local-database-${process.pid}`;
// The developer's own database, or the CI service, already holds port 5432.
const composeOverrideWithoutPort = 'services: { postgres: { ports: !override [] } }';

function compose(...args: string[]): void {
  execFileSync('docker', ['compose', '-p', projectName, '-f', composeFile, '-f', '-', ...args], {
    input: composeOverrideWithoutPort,
    stdio: 'pipe',
  });
}

function startDatabase(): void {
  compose('up', '-d', '--wait', 'postgres');
}

function runInDatabase(...command: string[]): void {
  compose('exec', '-T', 'postgres', ...command);
}

// psql exits with an error, and compose() throws, when the database does not accept the user.
function expectDatabaseAccepts(user: string, database: string): void {
  runInDatabase('psql', '-U', user, '-d', database, '-c', '\\conninfo');
}

describe('the local database of compose.yaml', () => {
  beforeEach(startDatabase);

  afterEach(() => {
    compose('down', '--volumes');
  });

  it('#1034 TC1 becomes healthy on a new volume, with the product and iam databases', () => {
    expectDatabaseAccepts('loomtiq', 'loomtiq');
    expectDatabaseAccepts('iam', 'iam');
  });

  it('#1034 TC1 keeps its data when the container is removed and started again', () => {
    runInDatabase('createdb', '-U', 'loomtiq', 'kept');

    compose('down');
    startDatabase();

    expectDatabaseAccepts('loomtiq', 'kept');
  });
});
