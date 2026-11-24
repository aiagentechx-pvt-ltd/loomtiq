import { configuredAdminUrl } from '../src/admin-url';

describe('configured admin url', () => {
  it('prefers TEST_DATABASE_URL over MIGRATION_DATABASE_URL', () => {
    expect(
      configuredAdminUrl({
        TEST_DATABASE_URL: ' postgresql://test-host/loomtiq ',
        MIGRATION_DATABASE_URL: 'postgresql://migration-host/loomtiq',
      }),
    ).toBe('postgresql://test-host/loomtiq');
    expect(
      configuredAdminUrl({
        MIGRATION_DATABASE_URL: ' postgresql://migration-host/loomtiq ',
      }),
    ).toBe('postgresql://migration-host/loomtiq');
    expect(configuredAdminUrl({})).toBeNull();
  });
});

describe('worker database name', () => {
  it('sanitizes the project, includes the pool id, and stays a short identifier', () => {
    const name = workerDatabaseName({
      NX_TASK_TARGET_PROJECT: 'platform-testing',
      VITEST_POOL_ID: '4',
    });
    expect(name).toBe('loomtiq_testing_platform_testing_w4');
    expect(name.length).toBeLessThanOrEqual(63);
    expect(name).not.toBe(TEMPLATE_DATABASE);
    expect(name).not.toBe('loomtiq');

    const longName = workerDatabaseName({
      NX_TASK_TARGET_PROJECT: 'platform-testing-with-a-very-long-project-name-that-overflows',
      VITEST_POOL_ID: '12',
    });
    expect(longName.length).toBeLessThanOrEqual(63);
    expect(longName).toMatch(/_w12$/);
    expect(longName).not.toBe(TEMPLATE_DATABASE);
  });
});
