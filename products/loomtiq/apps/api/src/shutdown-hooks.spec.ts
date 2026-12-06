import { Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

const closedPools: string[] = [];

@Injectable()
class PoolStub implements OnModuleDestroy {
  onModuleDestroy(): void {
    closedPools.push('pool');
  }
}

@Module({ providers: [PoolStub] })
class PoolStubModule {}

describe('shutdown hooks', () => {
  it('#154 TC1 closing an app with shutdown hooks enabled runs onModuleDestroy', async () => {
    closedPools.length = 0;
    const app = await NestFactory.create(PoolStubModule, { logger: false });
    const listenersBefore = process.listenerCount('SIGTERM');
    app.enableShutdownHooks();
    await app.init();
    expect(process.listenerCount('SIGTERM')).toBe(listenersBefore + 1);

    await app.close();

    expect(closedPools).toEqual(['pool']);
    expect(process.listenerCount('SIGTERM')).toBe(listenersBefore);
  });
});
