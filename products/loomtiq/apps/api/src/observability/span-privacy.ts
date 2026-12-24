import { SpanStatusCode } from '@opentelemetry/api';
import type { ReadableSpan, Span, SpanProcessor } from '@opentelemetry/sdk-trace';

const PG_SCOPE = '@opentelemetry/instrumentation-pg';

/**
 * Takes error texts out of a span before it ends. PostgreSQL repeats a refused parameter value in
 * its message. The exception event of the database span stays: it holds the error code only.
 */
export class SpanPrivacy implements SpanProcessor {
  onStart(): void {}

  onEnding(span: Span): void {
    if (span.status.code === SpanStatusCode.ERROR) {
      span.setStatus({ code: SpanStatusCode.ERROR });
    }
    if (span.instrumentationScope.name !== PG_SCOPE) {
      span.events.length = 0;
    }
  }

  onEnd(_span: ReadableSpan): void {}

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}
