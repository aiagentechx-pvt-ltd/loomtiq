import { RequestMethod, type INestApplication } from '@nestjs/common';

/** The version every module route is served under (engineering standards §9). */
export const API_VERSION_PREFIX = 'v1';

/** Sign-in routes and the health checks keep their paths: the identity provider and the platform probe them. */
const UNVERSIONED_ROUTES = [
  { path: 'health', method: RequestMethod.ALL },
  { path: 'health/live', method: RequestMethod.ALL },
  { path: 'auth', method: RequestMethod.ALL },
  { path: 'auth/{*rest}', method: RequestMethod.ALL },
];

/** The one place the prefix is set. The host and the integration tests both call it. */
export function applyApiVersionPrefix(app: INestApplication): void {
  app.setGlobalPrefix(API_VERSION_PREFIX, { exclude: UNVERSIONED_ROUTES });
}
