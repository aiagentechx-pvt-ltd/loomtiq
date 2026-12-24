import type { IncomingMessage } from 'node:http';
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

const SERVICE_NAME = 'loomtiq-api';
/** Also the longest a collector that does not answer can hold up a shutdown. */
const EXPORT_TIMEOUT_MS = 3_000;

let running: { readonly provider: TracerProvider; readonly logger: Logger } | undefined;

/**
 * Starts tracing when `OTEL_EXPORTER_OTLP_ENDPOINT` names a collector, and does nothing without it.
 * It patches `http` and `pg` as they are loaded, so it runs before anything that loads them.
 */
export function startTracing(
  env: NodeJS.ProcessEnv,
  logger: Logger,
  createExporter: () => SpanExporter = createCollectorExporter,
): void {
  // `loadEnv` refuses a malformed address a moment later, with a message that names the setting.
  if (!URL.canParse(env.OTEL_EXPORTER_OTLP_ENDPOINT ?? '')) {
    return;
  }
  setGlobalErrorHandler((error) => logExportFailure(logger, error));
  // Not registered as the global provider: a library with spans of its own would then send them too.
  const provider = new TracerProvider({
    resource: resourceFromAttributes({ 'service.name': SERVICE_NAME }).merge(
      detectResources({ detectors: [envDetector] }),
    ),
    spanProcessors: [new SpanPrivacy(), new BatchSpanProcessor({ exporter: createExporter() })],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  registerInstrumentations({
    tracerProvider: provider,
    instrumentations: [
      incomingRequests(),
      new PgInstrumentation({ requireParentSpan: true, ignoreConnectSpans: true }),
      callsToIam(env.IAM_BASE_URL ?? ''),
    ],
  });
  running = { provider, logger };
}

/** Sends the spans that are left. A collector that is down never fails the shutdown. */
export async function stopTracing(): Promise<void> {
  const stopping = running;
  running = undefined;
  await stopping?.provider
    .shutdown()
    .catch((error: unknown) => logExportFailure(stopping.logger, error));
}

function createCollectorExporter(): SpanExporter {
  return new OTLPTraceExporter({ timeoutMillis: EXPORT_TIMEOUT_MS });
}

/** Names the failure only: the error can carry the collector's whole answer. */
function logExportFailure(logger: Logger, error: unknown): void {
  logger.warn(
    { reason: error instanceof Error ? error.message : typeof error },
    'Traces could not be sent.',
  );
}

function incomingRequests(): HttpInstrumentation {
  return new HttpInstrumentation({
    // Outgoing calls through `http` go to storage providers, which get no trace header.
    disableOutgoingRequestInstrumentation: true,
    ignoreIncomingRequestHook: (request) => pathOf(request).startsWith('/health'),
    // The query can hold search text. The client address would come from a header the caller sets.
    startIncomingSpanHook: () => ({ 'url.query': undefined, 'client.address': undefined }),
    applyCustomAttributesOnSpan: nameAfterRoute,
  });
}

function pathOf(request: IncomingMessage): string {
  return request.url?.split('?')[0] ?? '';
}

/** `GET /v1/items/:id`, so all requests of one kind have one name. A request no route took keeps its method. */
function nameAfterRoute(span: Span, request: object): void {
  // Express leaves the matched route on the request.
  const { method, route } = request as { method?: string; route?: { path?: unknown } };
  if (typeof route?.path !== 'string') {
    return;
  }
  span.setAttribute('http.route', route.path);
  span.updateName(`${method} ${route.path}`);
}

function callsToIam(iamBaseUrl: string): UndiciInstrumentation {
  return new UndiciInstrumentation({
    requireParentforSpans: true,
    // No span and no trace header for any other service, such as a push provider.
    ignoreRequestHook: (request) => request.origin !== iamBaseUrl,
    startSpanHook: (request) => ({
      'url.full': `${request.origin}${request.path.split('?')[0]}`,
      'url.query': undefined,
    }),
  });
}
