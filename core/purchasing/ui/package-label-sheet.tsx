import { useCallback, useState, type ReactNode } from 'react';
import type { PackageLabel, PackageLabels, PrintLabelsCommand } from '@loomtiq/contracts';
import {
  Barcode,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  QrCode,
  quantityText,
  textOrDash,
  useLoaded,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages } from '@loomtiq/ui/shell';
import type { PackageLabelsApi } from './purchasing-read-api';

/** What a print action is asked to print: the declared packages of the sheet and the label kind. */
export interface PackageLabelPrintJob {
  packageIds: string[];
  kind: PrintLabelsCommand['kind'];
}

export interface PackageLabelSheetProps {
  api: PackageLabelsApi;
  expectedReceiptId: string;
  /** The host's extra print action, such as printing on a Zebra. Without it only the browser print shows. */
  printAction?: (job: PackageLabelPrintJob) => ReactNode;
}

const sheetCrumbs = [
  { labelKey: 'nav.purchasing' as const },
  { labelKey: 'nav.purchasing.inbound' as const },
];

function LabelBlock({ label }: { label: PackageLabel }) {
  const t = useMessages();
  return (
    <article className="lq-label" aria-label={label.packageCode}>
      <div className="lq-label-codes">
        <Barcode value={label.packageCode} />
        <QrCode value={label.packageCode} />
      </div>
      <p className="lq-label-code">{label.packageCode}</p>
      <p className="lq-label-of">
        {t('purchasing.labels.ofTotal', { number: label.number, total: label.total })}
      </p>
      <dl className="lq-label-facts">
        <div>
          <dt>{t('purchasing.labels.lot')}</dt>
          <dd>{textOrDash(label.lotCode)}</dd>
        </div>
        <div>
          <dt>{t('purchasing.labels.item')}</dt>
          <dd>
            {label.item.code} {label.item.name}
          </dd>
        </div>
        <div>
          <dt>{t('purchasing.labels.quantity')}</dt>
          <dd>{quantityText(label.quantity)}</dd>
        </div>
      </dl>
    </article>
  );
}

interface LabelsBodyProps {
  labels: PackageLabels;
  onPrint: () => void;
  printAction?: PackageLabelSheetProps['printAction'];
}

function LabelsBody({ labels, onPrint, printAction }: LabelsBodyProps) {
  const t = useMessages();
  if (labels.labels.length === 0) {
    return (
      <PageFrame crumbs={sheetCrumbs} titleKey="purchasing.labels.title">
        <EmptyState kind="nothing-yet" titleKey="purchasing.labels.empty" />
      </PageFrame>
    );
  }
  return (
    <PageFrame
      crumbs={sheetCrumbs}
      titleKey="purchasing.labels.title"
      actions={
        <>
          {printAction?.({ packageIds: labels.labels.map((label) => label.id), kind: 'unit_face' })}
          <Button primary onClick={onPrint}>
            {t('purchasing.labels.print')}
          </Button>
        </>
      }
    >
      <div className="lq-label-sheet">
        {labels.labels.map((label) => (
          <LabelBlock key={label.packageCode} label={label} />
        ))}
      </div>
    </PageFrame>
  );
}

function PackageLabelSheetLoad({
  api,
  expectedReceiptId,
  printAction,
  onRetry,
}: PackageLabelSheetProps & { onRetry: () => void }) {
  const load = useCallback(() => api.packageLabels(expectedReceiptId), [api, expectedReceiptId]);
  const loaded = useLoaded(load);

  if (loaded.kind === 'loading') {
    return (
      <PageFrame crumbs={sheetCrumbs} titleKey="purchasing.labels.title">
        <LoadingState />
      </PageFrame>
    );
  }
  if (loaded.kind === 'failed') {
    return (
      <PageFrame crumbs={sheetCrumbs} titleKey="purchasing.labels.title">
        <ErrorState titleKey="purchasing.labels.error" onRetry={onRetry} />
      </PageFrame>
    );
  }
  if (loaded.value === null) {
    return (
      <PageFrame crumbs={sheetCrumbs} titleKey="purchasing.labels.title">
        <EmptyState kind="no-match" titleKey="purchasing.labels.notFound" />
      </PageFrame>
    );
  }
  return (
    <LabelsBody
      labels={loaded.value}
      printAction={printAction}
      onPrint={() => {
        window.print();
      }}
    />
  );
}

/**
 * A printable sheet of package labels for one expected receipt. Each label is one 100 × 150 mm
 * page when the browser prints. The host registers the route (#74).
 */
export function PackageLabelSheet(props: PackageLabelSheetProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <PackageLabelSheetLoad
      key={attempt}
      {...props}
      onRetry={() => {
        setAttempt((current) => current + 1);
      }}
    />
  );
}
