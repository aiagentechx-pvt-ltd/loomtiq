import { FactList, InlineAlert, LoadingState, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { DispatchItems } from './dispatch-items';
import { useSettledSheet, type DispatchSheetApi } from './use-settled-sheet';

export interface DispatchSheetFactsProps {
  api: DispatchSheetApi;
  dispatchId: string;
}

/** What only the dispatch's sheet knows: who drives, the seal, the delivery note and the items. */
export function DispatchSheetFacts({ api, dispatchId }: DispatchSheetFactsProps) {
  const t = useMessages();
  const { state, retry } = useSettledSheet(api, dispatchId);
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return (
      <InlineAlert
        tone="error"
        title={t('shipping.detail.loadFailed')}
        action={{ label: t('shipping.detail.retry'), button: true, onClick: retry }}
      />
    );
  }
  const { sheet } = state;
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
