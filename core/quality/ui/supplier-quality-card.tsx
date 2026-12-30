import type { ReactNode } from 'react';
import { EmptyState, ErrorState, LoadingState, SectionCard } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';
import type { QualityPart } from './use-supplier-quality';

interface QualityCardProps<Value> {
  title: string;
  headerEnd?: ReactNode;
  errorKey: MessageKey;
  part: QualityPart<Value>;
  /** What the card says when there is nothing to show. Null when there is something. */
  emptyKeyOf: (value: Value) => MessageKey | null;
  children: (value: Value) => ReactNode;
}

function cardBody<Value>({
  errorKey,
  part: { read, retry },
  emptyKeyOf,
  children,
}: QualityCardProps<Value>): ReactNode {
  if (read.kind === 'loading') {
    return <LoadingState />;
  }
  if (read.kind === 'failed') {
    return <ErrorState titleKey={errorKey} onRetry={retry} />;
  }
  const emptyKey = emptyKeyOf(read.value);
  return emptyKey === null ? (
    children(read.value)
  ) : (
    <EmptyState kind="nothing-yet" titleKey={emptyKey} compact />
  );
}

/** A card of the supplier quality page over one read, which can fail without the other cards. */
export function QualityCard<Value>(props: QualityCardProps<Value>) {
  return (
    <SectionCard variant="plain" title={props.title} headerEnd={props.headerEnd}>
      {cardBody(props)}
    </SectionCard>
  );
}
