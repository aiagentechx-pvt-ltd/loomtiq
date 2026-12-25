import { useState, type ReactNode } from 'react';
import { ErrorState, LoadingState, SectionCard, useLoaded } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { ExportedPart, ExportRow } from './executive-export';
import { useExportedPart } from './exported-figures';

interface CardBodyProps<Value> {
  part: ExportedPart;
  /** Wrap it in `useCallback`, as `useLoaded` asks. */
  load: () => Promise<Value>;
  errorKey: MessageKey;
  /** The figures of the card for the export. */
  rowsOf: (value: Value) => readonly ExportRow[];
  /** `retry` reads this card again. */
  children: (value: Value, retry: () => void) => ReactNode;
}

function CardBody<Value>({
  part,
  load,
  errorKey,
  rowsOf,
  onRetry,
  children,
}: CardBodyProps<Value> & { onRetry: () => void }) {
  const read = useLoaded(load);
  useExportedPart(part, read, rowsOf);
  if (read.kind === 'loading') {
    return <LoadingState />;
  }
  if (read.kind === 'failed') {
    return <ErrorState titleKey={errorKey} onRetry={onRetry} />;
  }
  return children(read.value, onRetry);
}

/** How often the person asked to try again. As a key it mounts its card anew, so that card alone reads again. */
export function useRetry() {
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setAttempt((previous) => previous + 1);
  };
  return { attempt, retry };
}

interface LoadedCardProps<Value> extends CardBodyProps<Value> {
  titleKey: MessageKey;
  headerEnd: ReactNode;
}

/** A card over one read, with that read's own loading and failed states. */
export function LoadedCard<Value>({ titleKey, headerEnd, ...body }: LoadedCardProps<Value>) {
  const t = useMessages();
  const { attempt, retry } = useRetry();
  return (
    <SectionCard variant="plain" title={t(titleKey)} headerEnd={headerEnd}>
      <CardBody key={attempt} {...body} onRetry={retry} />
    </SectionCard>
  );
}
