import { useRef, useState, type ReactNode } from 'react';
import type { PackingListCommitResult } from '@loomtiq/contracts';
import { InlineAlert, type SelectOption } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { InboundHeaderActions } from './inbound-header-actions';
import { packageCountTotal } from './package-counts';
import type { ReplaceReceiptApi } from './packing-list-replace';
import { PackingListUpload } from './packing-list-upload';
import type { PurchasingPackingListApi, PurchasingReadApi } from './purchasing-read-api';

const PACKING_LIST_BOARD_LOOKUP_SIZE = 100;

async function packageCountFromBoard(
  boardApi: PurchasingReadApi,
  result: PackingListCommitResult,
): Promise<number | null> {
  const page = await boardApi.inboundBoard({
    pageSize: PACKING_LIST_BOARD_LOOKUP_SIZE,
    search: result.number,
  });
  const row = page.rows.find((entry) => entry.expectedReceiptId === result.expectedReceiptId);
  return row === undefined ? null : packageCountTotal(row.packageCounts);
}

interface PackingListImportProps {
  api: PurchasingPackingListApi;
  replaceApi?: ReplaceReceiptApi;
  boardApi: PurchasingReadApi;
  suppliers: readonly SelectOption<string>[];
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

interface ImportedPackingList {
  result: PackingListCommitResult;
  packageCount: number | null;
}

function importedTitle(
  t: ReturnType<typeof useMessages>,
  { result, packageCount }: ImportedPackingList,
): string {
  if (packageCount === null) {
    return t('purchasing.packingListUpload.importedNoCount', { number: result.number });
  }
  return t('purchasing.packingListUpload.imported', {
    number: result.number,
    packages: packageCount,
  });
}

/** The upload dialog, and under the header the alert that says what the last import made. */
function PackingListImport(props: PackingListImportProps) {
  const t = useMessages();
  const [imported, setImported] = useState<ImportedPackingList | null>(null);
  const newestImportNumber = useRef(0);
  return (
    <>
      {imported ? (
        <InlineAlert
          tone="success"
          title={importedTitle(t, imported)}
          onDismiss={() => setImported(null)}
        />
      ) : null}
      {props.open ? (
        <PackingListUpload
          api={props.api}
          replaceApi={props.replaceApi}
          suppliers={props.suppliers}
          open={props.open}
          onClose={props.onClose}
          onReceiptsChanged={props.onImported}
          onImported={(result) => {
            newestImportNumber.current += 1;
            const thisImportNumber = newestImportNumber.current;
            props.onImported();
            // The import is already saved, so a failed count lookup only drops the count from the alert.
            void packageCountFromBoard(props.boardApi, result)
              .catch(() => null)
              .then((packageCount) => {
                if (thisImportNumber === newestImportNumber.current) {
                  setImported({ result, packageCount });
                }
              });
          }}
        />
      ) : null}
    </>
  );
}

const inboundCrumbs: Crumb[] = [
  { labelKey: 'nav.purchasing' },
  { labelKey: 'nav.purchasing.inbound' },
];

interface InboundFrameProps {
  api: PurchasingReadApi;
  packingListApi?: PurchasingPackingListApi;
  replaceApi?: ReplaceReceiptApi;
  suppliers: readonly SelectOption<string>[];
  onImported: () => void;
  onNewExpectedReceipt?: () => void;
  children: ReactNode;
}

/** The board's page frame: crumbs, title, subtitle and header actions, with the import alert under them. */
export function InboundFrame({
  api,
  packingListApi,
  replaceApi,
  suppliers,
  onImported,
  onNewExpectedReceipt,
  children,
}: InboundFrameProps) {
  const t = useMessages();
  const [uploadOpen, setUploadOpen] = useState(false);
  return (
    <PageFrame
      crumbs={inboundCrumbs}
      titleKey="nav.purchasing.inbound"
      subtitle={t('purchasing.subtitle')}
      actions={
        <InboundHeaderActions
          onUploadPackingList={packingListApi ? () => setUploadOpen(true) : undefined}
          onNewExpectedReceipt={onNewExpectedReceipt}
        />
      }
    >
      {packingListApi ? (
        <PackingListImport
          api={packingListApi}
          replaceApi={replaceApi}
          boardApi={api}
          suppliers={suppliers}
          open={uploadOpen}
          onClose={() => setUploadOpen(false)}
          onImported={onImported}
        />
      ) : null}
      {children}
    </PageFrame>
  );
}
