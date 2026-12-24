import { setTimeout as delay } from 'node:timers/promises';
import { context, propagation, type Span } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { setGlobalErrorHandler, W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { detectResources, envDetector, resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, TracerProvider, type SpanExporter } from '@opentelemetry/sdk-trace';
import type { Logger } from 'pino';
import { SpanPrivacy } from './span-privacy';
import { withoutQuery } from './without-query';

const SERVICE_NAME = 'loomtiq-api';
const EXPORT_TIMEOUT_MS = 3_000;

let running: { readonly provider: TracerProvider; readonly logger: Logger } | undefined;

/**
 * Starts tracing when `OTEL_EXPORTER_OTLP_ENDPOINT` names a collector, and does nothing without it.
 * It patches `http` and `pg` as they are loaded, so it runs before anything that loads them.
 */
export function startTracing(
  env: NodeJS.ProcessEnv,
  logger: Logger,
  createExporter: (collector: string) => SpanExporter = createCollectorExporter,
): void {
  const collector = env.OTEL_EXPORTER_OTLP_ENDPOINT;
  // `loadEnv` refuses a malformed address a moment later, with a message that names the setting.
  if (!collector || !URL.canParse(collector)) {
    return;
  }
  setGlobalErrorHandler((error) => logExportFailure(logger, error));
  // Not registered as the global provider: a library with spans of its own would then send them too.
  const provider = new TracerProvider({
    resource: resourceFromAttributes({ 'service.name': SERVICE_NAME }).merge(
      detectResources({ detectors: [envDetector] }),
    ),
    spanProcessors: [
      new SpanPrivacy(),
      new BatchSpanProcessor({ exporter: createExporter(collector) }),
    ],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  registerInstrumentations({
    tracerProvider: provider,
    instrumentations: [
      incomingRequests(),
      // Spans for connections stay on: without them, a query that waited for a connection lands in
      // the trace of the request that gave the connection back.
      new PgInstrumentation({ requireParentSpan: true }),
      callsToIam(originOf(env.IAM_BASE_URL)),
    ],
  });
  running = { provider, logger };
}

/** Sends the spans that are left. A collector that is down neither fails the shutdown nor holds it up. */
export async function stopTracing(): Promise<void> {
  if (!running) {
    return;
  }
  const { provider, logger } = running;
  running = undefined;
  try {
    // The exporter's own timeout does not cover the time to connect.
    await Promise.race([provider.shutdown(), failAfter(EXPORT_TIMEOUT_MS)]);
  } catch (error) {
    logExportFailure(logger, error);
  }
}

async function failAfter(milliseconds: number): Promise<never> {
  await delay(milliseconds, undefined, { ref: false });
  throw new Error(`No answer within ${milliseconds} ms.`);
}

/** The address is given here, so that no other `OTEL_*` setting can send the traces elsewhere. */
function createCollectorExporter(collector: string): SpanExporter {
  return new OTLPTraceExporter({
    url: `${collector.replace(/\/$/, '')}/v1/traces`,
    timeoutMillis: EXPORT_TIMEOUT_MS,
  });
}

/** `loadEnv` keeps the origin of this address too, but it runs after tracing has started. */
function originOf(address: string | undefined): string | undefined {
  return address && URL.canParse(address) ? new URL(address).origin : undefined;
}

/** Logs the reason, not the error: that can carry the collector's whole answer. */
function logExportFailure(logger: Logger, error: unknown): void {
  logger.warn({ reason: reasonOf(error) }, 'Traces could not be sent.');
}

/** A host with two addresses that both refuse gives an error with a code and no message. */
function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) {
    return typeof error;
  }
  const { code } = error as NodeJS.ErrnoException;
  return error.message || code || error.name;
}

function incomingRequests(): HttpInstrumentation {
  return new HttpInstrumentation({
    // Outgoing calls through `http` go to storage providers, which get no trace header.
    disableOutgoingRequestInstrumentation: true,
    ignoreIncomingRequestHook: (request) => withoutQuery(request.url ?? '').startsWith('/health'),
    // A path can hold an employee code, which people sign in with, and a query can hold search
    // text. The caller chooses the server address. The rest describes a person's device.
    startIncomingSpanHook: () => ({
      'url.path': undefined,
      'url.query': undefined,
      'server.address': undefined,
      'client.address': undefined,
      'network.peer.address': undefined,
      'network.peer.port': undefined,
      'user_agent.original': undefined,
    }),
    applyCustomAttributesOnSpan: nameAfterRoute,
  });
}

/**
 * `GET /v1/master-data/organisation/branches/:code`, so all requests of one kind have one name.
 * A request no route took keeps its method.
 */
function nameAfterRoute(span: Span, request: object): void {
  // Express leaves the matched route on the request.
  const { method, route } = request as { method?: string; route?: { path?: unknown } };
  if (typeof route?.path !== 'string') {
    return;
  }
  span.setAttribute('http.route', route.path);
  span.updateName(`${method} ${route.path}`);
}

function callsToIam(iamOrigin: string | undefined): UndiciInstrumentation {
  return new UndiciInstrumentation({
    requireParentforSpans: true,
    // No span and no trace header for any other service, such as a push provider.
    ignoreRequestHook: (request) => request.origin !== iamOrigin,
    startSpanHook: (request) => ({
      'url.full': `${request.origin}${withoutQuery(request.path)}`,
      'url.query': undefined,
    }),
  });
}
