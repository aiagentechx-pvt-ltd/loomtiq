import { Controller, Get, Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { applyApiVersionPrefix } from './api-prefix';

@Controller('health')
class HealthStub {
  @Get()
  check(): string {
    return 'health';
  }
}

@Controller('auth')
class AuthStub {
  @Get('login')
  login(): string {
    return 'login';
  }
}

@Controller('master-data/organisation')
class OrganisationStub {
  @Get()
  read(): string {
    return 'organisation';
  }
}

@Module({ controllers: [HealthStub, AuthStub, OrganisationStub] })
class StubModule {}

describe('applyApiVersionPrefix', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(StubModule, { logger: false });
    applyApiVersionPrefix(app);
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (address === null || typeof address === 'string') {
      throw new Error('The stub api did not bind a TCP port.');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  async function statusOf(path: string): Promise<number> {
    return (await fetch(`${baseUrl}${path}`)).status;
  }

  it('serves a module route under /v1 and not without it', async () => {
    expect(await statusOf('/v1/master-data/organisation')).toBe(200);
    expect(await statusOf('/master-data/organisation')).toBe(404);
  });

  it('keeps the health check at its own path', async () => {
    expect(await statusOf('/health')).toBe(200);
    expect(await statusOf('/v1/health')).toBe(404);
  });

  it('keeps the sign-in routes at their own path', async () => {
    expect(await statusOf('/auth/login')).toBe(200);
    expect(await statusOf('/v1/auth/login')).toBe(404);
  });
});
