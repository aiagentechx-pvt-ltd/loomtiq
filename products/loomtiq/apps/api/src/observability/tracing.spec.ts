import { createRequire } from 'node:module';
import type * as Http from 'node:http';
import type { AddressInfo } from 'node:net';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { createLogger } from './logger';
import { requestLogIds } from './request-context';
import { startTracing, stopTracing } from './tracing';

// Vitest imports packages in a way the patches do not see. `require` is what the built API uses.
const require = createRequire(__filename);

async function answerOneRequest(): Promise<Record<string, string>> {
  const http = require('node:http') as typeof Http;
  let logIds: Record<string, string> = {};
  const server = http.createServer((_request, response) => {
    logIds = requestLogIds();
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await fetch(`http://127.0.0.1:${port}/`);
  await new Promise((resolve) => server.close(resolve));
  return logIds;
}

describe('tracing without a collector', () => {
  it.each([undefined, '', 'collector.internal'])(
    '#170 TC1 with the endpoint %j no exporter is made and a request has no span',
    async (endpoint) => {
      const createExporter = vi.fn(() => new InMemorySpanExporter());

      startTracing({ OTEL_EXPORTER_OTLP_ENDPOINT: endpoint }, createLogger(), createExporter);
      const logIds = await answerOneRequest();
      await stopTracing();

      expect(createExporter).not.toHaveBeenCalled();
      expect(logIds).toEqual({});
    },
  );
});

describe('tracing with a collector that never answers', () => {
  it('#170 TC5 the shutdown gives up after a few seconds and logs it', async () => {
    const never = () => new Promise<void>(() => undefined);
    const logger = createLogger();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    startTracing({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318' }, logger, () => ({
      export: () => undefined,
      forceFlush: never,
      shutdown: never,
    }));

    await stopTracing();

    expect(warn).toHaveBeenCalledWith(
      { reason: 'No answer within 3000 ms.' },
      'Traces could not be sent.',
    );
  });
});

describe('tracing with a collector that refuses', () => {
  it('#170 TC5 the log line names the code when the error has no message', async () => {
    const refused = Object.assign(new AggregateError([]), { code: 'ECONNREFUSED' });
    const logger = createLogger();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    startTracing({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318' }, logger, () => ({
      export: () => undefined,
      shutdown: () => Promise.reject(refused),
    }));

    await stopTracing();

    expect(warn).toHaveBeenCalledWith({ reason: 'ECONNREFUSED' }, 'Traces could not be sent.');
  });
});
