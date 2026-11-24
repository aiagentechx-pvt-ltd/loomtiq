export const APP_ROLE = 'loomtiq_app';

/**
 * Durations are a local default. The technical plan (D6) requires the settings and does not
 * choose the values. See platform/db/README.md.
 */
export const APP_ROLE_TIMEOUTS = {
  statement_timeout: '15s',
  lock_timeout: '3s',
  idle_in_transaction_session_timeout: '30s',
} as const;

export const MIGRATION_TABLE = 'schema_migration';

/** Stable advisory-lock key for one migration run on a database. */
export const MIGRATION_LOCK_KEY = 872_127;

/**
 * Advisory lock for role creation, alteration, and grants.
 * pg_advisory_lock does not cross databases, and roles are cluster-wide,
 * so this lock is taken on the postgres database.
 */
export const ROLE_SETUP_LOCK_KEY = 872_128;

/** Database that holds ROLE_SETUP_LOCK_KEY for every migrator on the cluster. */
export const ROLE_SETUP_LOCK_DATABASE = 'postgres';

export { migrationOwnerRole } from './identifiers';
