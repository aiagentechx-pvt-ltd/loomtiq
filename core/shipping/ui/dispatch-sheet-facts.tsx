import { useCallback, useEffect, useState } from 'react';
import type { DispatchSheet } from '@loomtiq/contracts';
import { FactList, InlineAlert, LoadingState, textOrDash, useLoaded } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { DispatchItems } from './dispatch-items';
import type { ShippingApi } from './shipping-api';

/** How long a dispatch stays selected before its sheet is read. */
const SELECTION_SETTLES_MS = 300;

export type DispatchSheetApi = Pick<ShippingApi, 'dispatch'>;

export interface DispatchSheetFactsProps {
  api: DispatchSheetApi;
  dispatchId: string;
}

function useHasSettled(): boolean {
  const [hasSettled, setHasSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setHasSettled(true);
    }, SELECTION_SETTLES_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  return hasSettled;
}

function SheetFacts({ sheet }: { sheet: DispatchSheet }) {
  const t = useMessages();
  return (
    <>
      <FactList
        entries={[
          { key: 'driver', label: t('shipping.form.driver'), value: sheet.driverName },
          { key: 'seal', label: t('shipping.form.seal'), value: textOrDash(sheet.sealRef) },
          {
            key: 'deliveryNote',
            label: t('shipping.form.deliveryNote'),
            value: textOrDash(sheet.deliveryNoteRef),
          },
        ]}
      />
      <DispatchItems lines={sheet.lines} />
    </>
  );
}

function LoadedSheetFacts({
  api,
  dispatchId,
  onRetry,
}: DispatchSheetFactsProps & { onRetry: () => void }) {
  const t = useMessages();
  const load = useCallback(() => api.dispatch(dispatchId), [api, dispatchId]);
  const loaded = useLoaded(load);
  if (loaded.kind === 'loading') {
    return <LoadingState />;
  }
  if (loaded.kind === 'failed') {
    return (
      <InlineAlert
        tone="error"
        title={t('shipping.detail.loadFailed')}
        action={{ label: t('shipping.detail.retry'), button: true, onClick: onRetry }}
      />
    );
  }
  if (loaded.value === null) {
    return <InlineAlert tone="error" title={t('shipping.sheet.notFound')} />;
  }
  return <SheetFacts sheet={loaded.value} />;
}

/**
 * What only the dispatch's sheet knows: who drives, the seal, the delivery note and the items. Give
 * it the dispatch id as `key`. Focus and typing in the search box move the selection too, so the
 * read waits until it rests: passing over ten rows reads one sheet, not ten.
 */
export function DispatchSheetFacts(props: DispatchSheetFactsProps) {
  const hasSettled = useHasSettled();
  const [attempt, setAttempt] = useState(0);
  if (!hasSettled) {
    return <LoadingState />;
  }
  return (
    <LoadedSheetFacts
      key={attempt}
      {...props}
      onRetry={() => {
        setAttempt(attempt + 1);
      }}
    />
  );
}
