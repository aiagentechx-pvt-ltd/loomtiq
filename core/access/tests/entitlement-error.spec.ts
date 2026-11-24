import 'reflect-metadata';
import { Controller, Get, Module, type INestApplication } from '@nestjs/common';
import { APP_FILTER, NestFactory } from '@nestjs/core';
import type { Pool } from 'pg';
import { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import { limitReached, planNotActive } from '@loomtiq/entitlements';
import { AccessModule, type AccessModuleOptions } from '../api/access.module';
import { EntitlementErrorFilter } from '../api/entitlement-error.filter';

/** Stands in for a write route that reserves a unit and is refused. */
@Controller('refused')
class RefusingController {
  @Get('limit')
  limit() {
    throw limitReached('named-user', 50, 50);
  }

  @Get('inactive')
  inactive() {
    throw planNotActive('site', 'expired');
  }
}

@Module({
  controllers: [RefusingController],
  providers: [{ provide: APP_FILTER, useClass: EntitlementErrorFilter }],
})
class RefusingModule {}

describe('entitlement refusals over HTTP', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(RefusingModule, { logger: false });
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers ENT-001 with 409, the limit and the count in use', async () => {
    const response = await fetch(`${baseUrl}/refused/limit`);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      code: 'ENT-001',
      message: 'Your plan allows 50 named-user, and 50 are in use.',
      kind: 'named-user',
      limit: 50,
      inUse: 50,
    });
  });

  it('answers ENT-002 with 409 and the kind', async () => {
    const response = await fetch(`${baseUrl}/refused/inactive`);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      code: 'ENT-002',
      message: 'Your plan is expired, so no new site can be added until it is renewed.',
      kind: 'site',
    });
  });

  it('is registered by the access module', () => {
    const options = {
      runtime: { databaseUrl: 'postgresql://unused@localhost/unused' },
      catalogue: new PermissionCatalogue(),
      db: {} as AppDatabase,
      pool: {} as Pool,
      verifier: {},
      oidc: {},
      identity: {},
    } as unknown as AccessModuleOptions;
    expect(AccessModule.register(options).providers).toContainEqual({
      provide: APP_FILTER,
      useClass: EntitlementErrorFilter,
    });
  });
});
