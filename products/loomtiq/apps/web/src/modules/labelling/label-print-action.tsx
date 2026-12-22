import { useState, type ReactNode } from 'react';
import type { PackageLabelPrintJob } from '@loomtiq/purchasing/ui';
import type { StockLabelPrintAction, StockLabelPrintJob } from '@loomtiq/inventory/ui';
import {
  PrintLabelDialog,
  type LabellingApi,
  type LabelSubjectsToPrint,
  type ReprintReasonOption,
} from '@loomtiq/labelling/ui';
import { InlineAlert } from '@loomtiq/ui/form';
import { Button, useMessages } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { allows } from '../registry';

type PrintingApi = Pick<LabellingApi, 'listPrinters' | 'print' | 'reprint'>;

/** What the host gives the print buttons: the labelling api and the read of the reprint reasons. */
export interface LabelPrinting {
  api: PrintingApi;
  readReasons: () => Promise<ReprintReasonOption[]>;
}

interface LabelPrintButtonsProps extends LabelPrinting {
  labels: LabelSubjectsToPrint;
  canPrint: boolean;
  canReprint: boolean;
}

type Open = 'print' | 'reprint' | null;

type ReasonsRead = Pick<LabelPrinting, 'readReasons'>;

/** The reasons for a reprint, read when the person asks to reprint; the dialog opens once they are in. */
function useReprintReasons({ readReasons }: ReasonsRead, onRead: () => void) {
  const [reasons, setReasons] = useState<readonly ReprintReasonOption[]>([]);
  const [isReading, setIsReading] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  async function read() {
    setHasFailed(false);
    setIsReading(true);
    try {
      setReasons(await readReasons());
      onRead();
    } catch {
      setHasFailed(true);
    } finally {
      setIsReading(false);
    }
  }

  return { reasons, isReading, hasFailed, read };
}

/**
 * Print on Zebra and Reprint on Zebra for one set of labels. Each opens the print dialog; the
 * reprint one reads the reasons first, because the dialog asks for one.
 */
function LabelPrintButtons(props: LabelPrintButtonsProps) {
  const { labels, api, canPrint, canReprint } = props;
  const t = useMessages();
  const [open, setOpen] = useState<Open>(null);
  const reasons = useReprintReasons(props, () => {
    setOpen('reprint');
  });
  const kind = t(`labelling.kind.${labels.kind}`);
  const close = () => {
    setOpen(null);
  };

  return (
    <>
      {canPrint ? (
        <Button
          aria-label={t('labelling.print.actionNamed', { kind })}
          onClick={() => {
            setOpen('print');
          }}
        >
          {t('labelling.print.action')}
        </Button>
      ) : null}
      {canReprint ? (
        <Button
          aria-label={t('labelling.reprint.actionNamed', { kind })}
          busy={reasons.isReading}
          onClick={() => {
            void reasons.read();
          }}
        >
          {t('labelling.reprint.action')}
        </Button>
      ) : null}
      {reasons.hasFailed ? (
        <InlineAlert tone="error" title={t('labelling.reprint.error.reasons')} />
      ) : null}
      {open === null ? null : (
        <PrintLabelDialog
          api={api}
          labels={labels}
          printedBefore={open === 'reprint'}
          reasons={reasons.reasons}
          onClose={close}
          onPrinted={close}
        />
      )}
    </>
  );
}

function buttonsFor(
  menu: MenuResponse | null,
  printing: LabelPrinting,
  labels: LabelSubjectsToPrint,
) {
  return (
    <LabelPrintButtons
      {...printing}
      labels={labels}
      canPrint={allows(menu, 'labelling.print.save')}
      canReprint={allows(menu, 'labelling.reprint.save')}
    />
  );
}

/** The slots take the buttons only for a person who may print or reprint; otherwise they keep their own. */
function mayPrint(menu: MenuResponse | null): boolean {
  return allows(menu, 'labelling.print.save') || allows(menu, 'labelling.reprint.save');
}

/** The package label sheet's slot: the declared packages of the receipt. */
export function packageLabelPrintAction(
  menu: MenuResponse | null,
  printing: LabelPrinting,
): ((job: PackageLabelPrintJob) => ReactNode) | undefined {
  if (!mayPrint(menu)) {
    return undefined;
  }
  return (job) =>
    buttonsFor(menu, printing, {
      kind: job.kind,
      subjects: job.packageIds.map((id) => ({ kind: 'declared_package', id })),
    });
}

/** The stock explorer's slot: a bin label is for a place, any other label for the handling unit. */
export function stockLabelPrintAction(
  menu: MenuResponse | null,
  printing: LabelPrinting,
): StockLabelPrintAction | undefined {
  if (!mayPrint(menu)) {
    return undefined;
  }
  return (job: StockLabelPrintJob) =>
    buttonsFor(menu, printing, {
      kind: job.kind,
      subjects: job.subjectIds.map((id) => ({
        kind: job.kind === 'bin' ? 'place' : 'handling_unit',
        id,
      })),
    });
}
