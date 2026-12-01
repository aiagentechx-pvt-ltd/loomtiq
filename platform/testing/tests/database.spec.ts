import { configuredAdminUrl } from '../src/admin-url';
import {
  isProtectedDatabase,
  TEMPLATE_DATABASE,
  templateDatabaseName,
  workerDatabaseName,
} from '../src/database.sql-escape';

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
    expect(longName.startsWith('lq_test_')).toBe(true);
    expect(longName).toMatch(/_w12$/);
    expect(longName).not.toBe(TEMPLATE_DATABASE);
  });
});

describe('test database lane', () => {
  it('TST-T01 TC1 keeps the current names when no lane is set', () => {
    expect(templateDatabaseName({})).toBe('loomtiq_testing_template');
    expect(
      workerDatabaseName({ NX_TASK_TARGET_PROJECT: 'platform-testing', VITEST_POOL_ID: '4' }),
    ).toBe('loomtiq_testing_platform_testing_w4');
  });

  it('TST-T01 TC2 puts the lane in the template and worker names and keeps long names short', () => {
    const env = { LOOMTIQ_DB_LANE: 'a', VITEST_POOL_ID: '12' };
    expect(templateDatabaseName(env)).toBe('loomtiq_testing_template_a');
    expect(workerDatabaseName({ ...env, NX_TASK_TARGET_PROJECT: 'platform-testing' })).toBe(
      'loomtiq_testing_a_platform_testing_w12',
    );
    const longName = workerDatabaseName({
      ...env,
      NX_TASK_TARGET_PROJECT: 'platform-testing-with-a-very-long-project-name-that-overflows',
    });
    expect(longName.length).toBeLessThanOrEqual(63);
    expect(longName).toMatch(/^lq_test_a_[a-z0-9_]+_w12$/);
  });

  it.each(['A', 'a-b', 'abcdefghi', ''])('TST-T01 TC3 refuses the lane "%s"', (lane) => {
    expect(() => templateDatabaseName({ LOOMTIQ_DB_LANE: lane })).toThrow(/LOOMTIQ_DB_LANE/);
    expect(() => workerDatabaseName({ LOOMTIQ_DB_LANE: lane })).toThrow(/LOOMTIQ_DB_LANE/);
  });

  it('TST-T01 TC4 protects every lane template, the CI database and the default template', () => {
    expect(isProtectedDatabase('loomtiq_testing_template_a')).toBe(true);
    expect(isProtectedDatabase('loomtiq_testing_template')).toBe(true);
    expect(isProtectedDatabase('loomtiq')).toBe(true);
    expect(isProtectedDatabase('loomtiq_testing_a_platform_testing_w1')).toBe(false);
  });
});
