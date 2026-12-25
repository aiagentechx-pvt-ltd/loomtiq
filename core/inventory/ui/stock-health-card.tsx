import type { ReactNode } from 'react';
import { EmptyState, ErrorState, LoadingState, SectionCard } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { HealthPart } from './use-stock-health';

interface HealthCardProps<Value> {
  titleKey: MessageKey;
  errorKey: MessageKey;
  headerEnd: ReactNode;
  part: HealthPart<Value>;
  /** What the card says instead of its figures when there is nothing to list. */
  emptyKeyOf: (value: Value) => MessageKey | null;
  children: (value: Value) => ReactNode;
  /** Stays below the figures in every state. */
  footer?: ReactNode;
}

function HealthCardBody<Value>({
  errorKey,
  part,
  emptyKeyOf,
  children,
}: Pick<HealthCardProps<Value>, 'errorKey' | 'part' | 'emptyKeyOf' | 'children'>) {
  if (part.read.kind === 'loading') {
    return <LoadingState />;
  }
  if (part.read.kind === 'failed') {
    return <ErrorState titleKey={errorKey} onRetry={part.retry} />;
  }
  const emptyKey = emptyKeyOf(part.read.value);
  return emptyKey === null ? (
    children(part.read.value)
  ) : (
    <EmptyState kind="nothing-yet" titleKey={emptyKey} compact />
  );
}

/** A card of the stock health page over one read, with that read's own loading and failed states. */
export function HealthCard<Value>({
  titleKey,
  headerEnd,
  footer,
  ...body
}: HealthCardProps<Value>) {
  const t = useMessages();
  return (
    <SectionCard variant="plain" title={t(titleKey)} headerEnd={headerEnd}>
      <HealthCardBody {...body} />
      {footer}
    </SectionCard>
  );
}
