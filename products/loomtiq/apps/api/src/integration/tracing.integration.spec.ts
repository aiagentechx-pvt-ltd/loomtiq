import 'reflect-metadata';
import { createRequire } from 'node:module';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { Writable } from 'node:stream';
import { Controller, Get, Module, Param, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { ExportResultCode } from '@opentelemetry/core';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';
import { eq } from 'drizzle-orm';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import { useTestDatabase } from '@loomtiq/testing';
import { createLogger } from '../observability/logger';
import { requestLogging } from '../observability/request-logging';
import { startTracing } from '../observability/tracing';
import { TracingShutdown } from '../observability/tracing-shutdown';

const CALLER_TRACE_ID = '0af7651916cd43dd8448eb211c80319c';
const SECRET = 'secret-parameter';
/** More requests at once than the pool has connections, so that some of them wait for one. */
const CROWD_SIZE = 40;

const database = useTestDatabase();
const sent: ReadableSpan[] = [];
const exporter: SpanExporter = {
  export: (spans, done) => {
    sent.push(...spans);
    done({ code: ExportResultCode.SUCCESS });
  },
  shutdown: () => Promise.resolve(),
};
const logLines: string[] = [];
const logger = createLogger(
  new Writable({
    write(chunk: Buffer, _encoding, done) {
      logLines.push(chunk.toString());
      done();
    },
  }),
);

/** Another service, written on sockets so that tracing does not see it. It keeps what it receives. */
class ServiceStub {
  readonly received: string[] = [];
  url = '';
  private readonly server: Server = createServer((socket) => {
    socket.once('data', (chunk) => {
      const request = chunk.toString();
      this.received.push(request);
      if (request.startsWith('GET /refused')) {
        socket.destroy();
        return;
      }
      socket.end('HTTP/1.1 200 OK\r\ncontent-length: 0\r\nconnection: close\r\n\r\n');
    });
  });

  async start(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    await new Promise((resolve) => this.server.close(resolve));
  }
}

const iam = new ServiceStub();
const pushProvider = new ServiceStub();

/** PostgreSQL's own catalogue, so the test needs no table. */
const catalogue = pgTable('pg_class', { relname: text(), relpages: integer() });

@Controller('relations')
class RelationsController {
  @Get(':name')
  read(@Param('name') name: string) {
    return database.app.select().from(catalogue).where(eq(catalogue.relname, name));
  }

  /** PostgreSQL refuses the text for an integer column, and repeats it in its message. */
  @Get('pages/:pages')
  readByPages(@Param('pages') pages: string) {
    return database.app
      .select()
      .from(catalogue)
      .where(eq(catalogue.relpages, pages as unknown as number));
  }
}

@Controller('crowd')
class CrowdController {
  @Get()
  read() {
    return database.app.select().from(catalogue).where(eq(catalogue.relname, SECRET));
  }
}

@Controller('calls')
class CallsController {
  @Get()
  async callOtherServices() {
    await fetch(`${iam.url}/token?code=${SECRET}`);
    await fetch(`${pushProvider.url}/send`);
    await fetch(`${iam.url}/refused`).catch(() => undefined);
  }
}

@Controller('health')
class HealthController {
  @Get()
  check() {
    return database.app.select().from(catalogue).limit(1);
  }
}

@Module({
  controllers: [RelationsController, CallsController, CrowdController, HealthController],
  providers: [TracingShutdown],
})
class TracedModule {}

describe('tracing with a collector', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    await Promise.all([iam.start(), pushProvider.start()]);
    startTracing(
      { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318', IAM_BASE_URL: `${iam.url}/` },
      logger,
      () => exporter,
    );
    // Vitest imports packages in a way the patches do not see. `require` is what the built API uses.
    const require = createRequire(__filename);
    require('node:http');
    require('pg');
    // The pool was loaded with the test database, before tracing started.
    createRequire(require.resolve('pg'))('pg-pool');
    app = await NestFactory.create(TracedModule, { logger: false });
    app.use(requestLogging(logger));
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;

    await fetch(`${baseUrl}/health`);
    await fetch(`${baseUrl}/relations/${SECRET}?search=${SECRET}`, {
      headers: { traceparent: `00-${CALLER_TRACE_ID}-b7ad6b7169203331-01` },
    });
    await fetch(`${baseUrl}/relations/pages/${SECRET}`);
    await fetch(`${baseUrl}/calls`);
    await Promise.all(Array.from({ length: CROWD_SIZE }, () => fetch(`${baseUrl}/crowd`)));
    // Closing sends the spans, as it does on SIGTERM.
    await app.close();
    await Promise.all([iam.stop(), pushProvider.stop()]);
  });

  const requestSpans = () => sent.filter((span) => span.kind === SpanKind.SERVER);
  const callSpans = () => sent.filter((span) => span.attributes['url.full'] !== undefined);
  const databaseSpans = () => sent.filter((span) => 'db.query.text' in span.attributes);

  it('#170 TC2 a request makes an HTTP span and a database span in the trace of its caller', () => {
    const [request] = requestSpans();
    const [query] = databaseSpans();

    expect(request?.name).toBe('GET /relations/:name');
    expect(request?.spanContext().traceId).toBe(CALLER_TRACE_ID);
    expect(query?.spanContext().traceId).toBe(CALLER_TRACE_ID);
    expect(query?.parentSpanContext?.spanId).toBe(request?.spanContext().spanId);
  });

  it('#170 TC3 no span holds a parameter value, a query string or the text of an error', () => {
    const [, refused] = databaseSpans();

    expect(refused?.status).toEqual({ code: SpanStatusCode.ERROR });
    expect(JSON.stringify(refused?.events)).toContain('22P02');
    for (const span of sent) {
      const { 'url.path': path, ...attributes } = span.attributes;
      const recorded = [span.name, attributes, span.status, span.events];
      expect(JSON.stringify(recorded)).not.toContain(SECRET);
      expect(path ?? '').not.toContain('?');
    }
  });

  it('#170 TC3 the span of a request does not hold the address or the browser of the device', () => {
    for (const { attributes } of requestSpans()) {
      expect(attributes).not.toHaveProperty(['client.address']);
      expect(attributes).not.toHaveProperty(['network.peer.address']);
      expect(attributes).not.toHaveProperty(['user_agent.original']);
    }
  });

  it('#170 TC2 a call to IAM has a span and carries the trace, and no other service gets it', () => {
    const [token, refused, ...others] = callSpans();

    expect(token?.attributes['url.full']).toBe(`${iam.url}/token`);
    expect(iam.received[0]).toContain(token?.spanContext().traceId);
    expect(pushProvider.received).toHaveLength(1);
    expect(pushProvider.received[0]).not.toContain('traceparent');
    expect(others).toEqual([]);
    expect(refused?.status).toEqual({ code: SpanStatusCode.ERROR });
    expect(refused?.events).toEqual([]);
  });

  it('#170 TC2 a query that waited for a connection stays in the trace of its own request', () => {
    const crowd = requestSpans().filter((span) => span.name === 'GET /crowd');
    const queriesPerRequest = crowd.map(
      (request) =>
        databaseSpans().filter(
          (query) => query.parentSpanContext?.spanId === request.spanContext().spanId,
        ).length,
    );

    expect(queriesPerRequest).toEqual(Array.from({ length: CROWD_SIZE }, () => 1));
  });

  it('#170 TC4 the log line of a request names its trace and span', () => {
    const [request] = requestSpans();
    const lines = logLines.map((line) => JSON.parse(line) as Record<string, unknown>);

    expect(lines).toContainEqual(
      expect.objectContaining({
        path: `/relations/${SECRET}`,
        trace_id: CALLER_TRACE_ID,
        span_id: request?.spanContext().spanId,
      }),
    );
  });

  it('#170 TC5 the spans still waiting are sent when the app closes', () => {
    expect(new Set(requestSpans().map((span) => span.name))).toEqual(
      new Set(['GET /relations/:name', 'GET /relations/pages/:pages', 'GET /calls', 'GET /crowd']),
    );
  });

  it('#170 TC2 the health check has no span', () => {
    expect(requestSpans().map((span) => span.attributes['url.path'])).not.toContain('/health');
    expect(databaseSpans()).toHaveLength(2 + CROWD_SIZE);
  });
});
