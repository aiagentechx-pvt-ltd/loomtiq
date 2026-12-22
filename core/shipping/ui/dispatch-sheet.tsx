import { useCallback, useState } from 'react';
import { Button, EmptyState, ErrorState, LoadingState, Tabs, useLoaded } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb, type MessageKey } from '@loomtiq/ui/shell';
import { DispatchNote } from './dispatch-note';
import { OutboundGatePass } from './outbound-gate-pass';
import { PickingList } from './picking-list';
import type { ShippingApi } from './shipping-api';

const sheetCrumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'shipping.title' }];

const documents = [
  { key: 'note', labelKey: 'shipping.sheet.choice.note', Document: DispatchNote },
  { key: 'pass', labelKey: 'shipping.sheet.choice.pass', Document: OutboundGatePass },
  { key: 'picking', labelKey: 'shipping.sheet.choice.picking', Document: PickingList },
] as const satisfies readonly { key: string; labelKey: MessageKey; Document: unknown }[];

type DocumentKey = (typeof documents)[number]['key'];

function documentOf(key: string) {
  return documents.find((entry) => entry.key === key) ?? documents[0];
}

export interface DispatchSheetViewProps {
  api: Pick<ShippingApi, 'dispatch'>;
  dispatchId: string;
}

function DispatchSheetLoad({
  api,
  dispatchId,
  onRetry,
}: DispatchSheetViewProps & { onRetry: () => void }) {
  const t = useMessages();
  const [documentKey, setDocumentKey] = useState<DocumentKey>('note');
  const load = useCallback(() => api.dispatch(dispatchId), [api, dispatchId]);
  const loaded = useLoaded(load);

  if (loaded.kind === 'loading') {
    return (
      <PageFrame crumbs={sheetCrumbs} titleKey="shipping.sheet.title">
        <LoadingState />
      </PageFrame>
    );
  }
  if (loaded.kind === 'failed') {
    return (
      <PageFrame crumbs={sheetCrumbs} titleKey="shipping.sheet.title">
        <ErrorState titleKey="shipping.sheet.error" onRetry={onRetry} />
      </PageFrame>
    );
  }
  if (loaded.value === null) {
    return (
      <PageFrame crumbs={sheetCrumbs} titleKey="shipping.sheet.title">
        <EmptyState kind="no-match" titleKey="shipping.sheet.notFound" />
      </PageFrame>
    );
  }
  const { Document } = documentOf(documentKey);
  return (
    <PageFrame
      crumbs={sheetCrumbs}
      titleKey="shipping.sheet.title"
      actions={
        <Button
          primary
          onClick={() => {
            window.print();
          }}
        >
          {t('shipping.sheet.print')}
        </Button>
      }
    >
      <Tabs
        aria-label={t('shipping.sheet.choice.label')}
        active={documentKey}
        onChange={(key) => {
          setDocumentKey(documentOf(key).key);
        }}
        items={documents.map((entry) => ({ key: entry.key, label: t(entry.labelKey) }))}
      />
      <Document sheet={loaded.value} />
    </PageFrame>
  );
}

/**
 * One dispatch as a printable document, chosen from the dispatch note, the outbound gate pass
 * and the picking list. One document shows at a time, so the browser prints only that one.
 */
export function DispatchSheetView(props: DispatchSheetViewProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <DispatchSheetLoad
      key={attempt}
      {...props}
      onRetry={() => {
        setAttempt((current) => current + 1);
      }}
    />
  );
}
