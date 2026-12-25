import type { ReactNode } from 'react';
import { ErrorState, LoadingState, SectionCard } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { HealthPart } from './use-stock-health';

interface HealthCardProps<Value> {
  titleKey: MessageKey;
  errorKey: MessageKey;
  headerEnd: ReactNode;
  part: HealthPart<Value>;
  children: (value: Value) => ReactNode;
}

function HealthCardBody<Value>({
  errorKey,
  part,
  children,
}: Pick<HealthCardProps<Value>, 'errorKey' | 'part' | 'children'>) {
  if (part.read.kind === 'loading') {
    return <LoadingState />;
  }
  if (part.read.kind === 'failed') {
    return <ErrorState titleKey={errorKey} onRetry={part.retry} />;
  }
  return children(part.read.value);
}

/** A card of the stock health page over one read, with that read's own loading and failed states. */
export function HealthCard<Value>({ titleKey, headerEnd, ...body }: HealthCardProps<Value>) {
  const t = useMessages();
  return (
    <SectionCard variant="plain" title={t(titleKey)} headerEnd={headerEnd}>
      <HealthCardBody {...body} />
    </SectionCard>
  );
}
