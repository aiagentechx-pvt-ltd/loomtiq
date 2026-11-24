import { externalAdminUrl, testDatabaseName } from './test-database.js';

const service = 'postgresql://loomtiq:loomtiq@127.0.0.1:5432/loomtiq';
const iam = 'postgresql://iam:iam@127.0.0.1:5432/postgres';

describe('externalAdminUrl', () => {
  it('prefers IAM_TEST_DATABASE_URL', () => {
    expect(
      externalAdminUrl({
        IAM_TEST_DATABASE_URL: iam,
        MIGRATION_DATABASE_URL: service,
      }),
    ).toBe(iam);
  });

  it('uses the CI migration URL when the iam URL is unset', () => {
    expect(externalAdminUrl({ MIGRATION_DATABASE_URL: service })).toBe(service);
    expect(externalAdminUrl({ IAM_TEST_DATABASE_URL: '  ', MIGRATION_DATABASE_URL: service })).toBe(
      service,
    );
  });

  it('returns null so the test can start Testcontainers', () => {
    expect(externalAdminUrl({})).toBeNull();
    expect(externalAdminUrl({ IAM_TEST_DATABASE_URL: '', MIGRATION_DATABASE_URL: ' ' })).toBeNull();
  });

  it('names the test database iam unless a worktree overrides it', () => {
    expect(testDatabaseName({})).toBe('iam');
    expect(testDatabaseName({ IAM_TEST_DATABASE_NAME: '  ' })).toBe('iam');
    expect(testDatabaseName({ IAM_TEST_DATABASE_NAME: 'iam_other' })).toBe('iam_other');
  });
});
