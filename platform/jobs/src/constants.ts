/**
 * System tables live in this schema of the application database. The migration
 * step creates it and grants it to the runtime role. The API process never runs DDL.
 */
export const JOBS_SCHEMA = 'dbos';

export const JOBS_DATASOURCE_NAME = 'jobs-app';
