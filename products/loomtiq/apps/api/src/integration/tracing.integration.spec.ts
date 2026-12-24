import 'reflect-metadata';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { Controller, Get, Module, Param, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { InMemorySpanExporter, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { eq } from 'drizzle-orm';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import { useTestDatabase } from '@loomtiq/testing';
import { createLogger } from '../observability/logger';
import { requestLogging } from '../observability/request-logging';
import { startTracing } from '../observability/tracing';
import { TracingShutdown } from '../observability/tracing-shutdown';

const CALLER_TRACE_ID = '0af7651916cd43dd8448eb211c80319c';
const SECRET = 'secret-parameter';

const database = useTestDatabase();
const exporter = new InMemorySpanExporter();
const logLines: string[] = [];
const logger = createLogger(
  new Writable({
    write(chunk: Buffer, _encoding, done) {
      logLines.push(chunk.toString());
      done();
    },
  }),
);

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

@Controller('health')
class HealthController {
  @Get()
  check() {
    return database.app.select().from(catalogue).limit(1);
  }
}

@Module({ controllers: [RelationsController, HealthController], providers: [TracingShutdown] })
class TracedModule {}

describe('tracing with a collector', () => {
  let app: INestApplication;
  let baseUrl: string;
  /** The exporter forgets its spans when it is shut down. */
  const sent: ReadableSpan[] = [];

  beforeAll(async () => {
    const exportSpans = exporter.export.bind(exporter);
    exporter.export = (spans, done) => {
      sent.push(...spans);
      exportSpans(spans, done);
    };
    startTracing(
      { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318', IAM_BASE_URL: 'http://127.0.0.1' },
      logger,
      () => exporter,
    );
    // Vitest imports packages in a way the patches do not see. `require` is what the built API uses.
    const require = createRequire(__filename);
    require('node:http');
    require('pg');
    app = await NestFactory.create(TracedModule, { logger: false });
    app.use(requestLogging(logger));
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;

    await fetch(`${baseUrl}/health`);
    await fetch(`${baseUrl}/relations/${SECRET}?search=${SECRET}`, {
      headers: { traceparent: `00-${CALLER_TRACE_ID}-b7ad6b7169203331-01` },
    });
    await fetch(`${baseUrl}/relations/pages/${SECRET}`);
    // Closing sends the spans, as it does on SIGTERM.
    await app.close();
  });

  const requestSpans = () => sent.filter((span) => span.kind === SpanKind.SERVER);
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

  it('#170 TC5 the spans still waiting are sent when the app closes, and none for the health check', () => {
    expect(requestSpans().map((span) => span.name)).toEqual([
      'GET /relations/:name',
      'GET /relations/pages/:pages',
    ]);
  });
});
