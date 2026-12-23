import { useCallback, useRef, useState, type ReactNode } from 'react';
import type { PackingListCommitResult } from '@loomtiq/contracts';
import { InlineAlert, usePagedLoad } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { InboundHeaderActions } from './inbound-header-actions';
import { packageCountTotal } from './package-counts';
import type { ReplaceReceiptApi } from './packing-list-replace';
import { PackingListUpload, type PackingListUploadProps } from './packing-list-upload';
import type { InboundPackingListApi, PurchasingReadApi } from './purchasing-read-api';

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
  api: InboundPackingListApi;
  replaceApi?: ReplaceReceiptApi;
  boardApi: PurchasingReadApi;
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

type UploadFromBoardProps = Omit<
  PackingListUploadProps,
  'api' | 'suppliers' | 'suppliersProblem' | 'fixedSupplierId'
> & { api: InboundPackingListApi };

/** The upload for a clerk, who picks one of the suppliers with open order lines. */
function UploadFromBoard({ api, ...upload }: UploadFromBoardProps) {
  const t = useMessages();
  const loadSuppliers = useCallback(
    async () => ({ rows: (await api.openOrderSuppliers()).rows, nextPageToken: null }),
    [api],
  );
  const { state, retry } = usePagedLoad(loadSuppliers);
  const suppliers = state.kind === 'ready' ? state.rows : [];
  return (
    <PackingListUpload
      {...upload}
      api={api}
      suppliers={suppliers.map(({ id, code, name }) => ({ value: id, label: `${code} ${name}` }))}
      suppliersProblem={
        <>
          {state.kind === 'failed' ? (
            <InlineAlert
              tone="error"
              title={t('purchasing.packingListUpload.suppliersFailed')}
              action={{ label: t('list.error.retry'), onClick: retry }}
            />
          ) : null}
          {state.kind === 'ready' && suppliers.length === 0 ? (
            <InlineAlert tone="info" title={t('purchasing.newExpectedReceipt.noSuppliers')} />
          ) : null}
        </>
      }
    />
  );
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
        <UploadFromBoard
          api={props.api}
          replaceApi={props.replaceApi}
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
  packingListApi?: InboundPackingListApi;
  replaceApi?: ReplaceReceiptApi;
  onImported: () => void;
  onNewExpectedReceipt?: () => void;
  children: ReactNode;
}

/** The board's page frame: crumbs, title, subtitle and header actions, with the import alert under them. */
export function InboundFrame({
  api,
  packingListApi,
  replaceApi,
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
          open={uploadOpen}
          onClose={() => setUploadOpen(false)}
          onImported={onImported}
        />
      ) : null}
      {children}
    </PageFrame>
  );
}
