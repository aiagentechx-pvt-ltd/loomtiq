import { createRequire } from 'node:module';
import type * as Http from 'node:http';
import type { AddressInfo } from 'node:net';
import { trace } from '@opentelemetry/api';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { createLogger } from './logger';
import { requestLogIds } from './request-context';
import { startTracing, stopTracing } from './tracing';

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
      expect(trace.getActiveSpan()).toBeUndefined();
    },
  );
});
