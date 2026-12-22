import { useState } from 'react';
import type { Printer } from '@loomtiq/contracts';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  PlanTableCard,
  Stack,
  type ActionGrant,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { LabellingApi } from './labelling-api';
import { filterPrinters, noPrinterFilters, PrinterFilters } from './printer-filters';
import { PrinterFormDrawer } from './printer-form-drawer';
import { PrinterTable } from './printer-table';
import { usePrinters } from './use-printers';

const PRINTER_CRUMBS: Crumb[] = [
  { labelKey: 'nav.administration' },
  { labelKey: 'labelling.printers.title' },
];

export interface PrinterScreenProps {
  api: LabellingApi;
  /** Without grants the screen only shows the printers. */
  grants?: readonly ActionGrant[];
}

function AddPrinterButton({ onAdd }: { onAdd: () => void }) {
  const t = useMessages();
  return (
    <Button primary onClick={onAdd}>
      {t('labelling.printers.add')}
    </Button>
  );
}

/** The `save` action of the printer menu registers and changes printers. */
function canSavePrinters(grants: readonly ActionGrant[]): boolean {
  return grants.some(
    (grant) =>
      grant.module === 'labelling' && grant.menu === 'printer' && grant.actions.includes('save'),
  );
}

type Editing = { printer: Printer | null } | null;

/** The printers of the branch, with a search and a state filter, and a drawer to add or change one. */
export function PrinterScreen({ api, grants = [] }: PrinterScreenProps) {
  const t = useMessages();
  const { state: printers, read } = usePrinters(api);
  const [filters, setFilters] = useState(noPrinterFilters);
  const [editing, setEditing] = useState<Editing>(null);
  const canSave = canSavePrinters(grants);

  return (
    <PageFrame
      crumbs={PRINTER_CRUMBS}
      titleKey="labelling.printers.title"
      subtitle={t('labelling.printers.subtitle')}
      actions={
        canSave ? (
          <AddPrinterButton
            onAdd={() => {
              setEditing({ printer: null });
            }}
          />
        ) : null
      }
    >
      <Stack>
        <PrinterBody
          read={printers}
          filters={filters}
          onFilters={setFilters}
          onRetry={read}
          onEdit={
            canSave
              ? (printer) => {
                  setEditing({ printer });
                }
              : undefined
          }
        />
      </Stack>
      {editing === null ? null : (
        <PrinterFormDrawer
          api={api}
          printer={editing.printer}
          onClose={() => {
            setEditing(null);
          }}
          onSaved={() => {
            setEditing(null);
            read();
          }}
        />
      )}
    </PageFrame>
  );
}

interface PrinterListProps {
  printers: readonly Printer[];
  filters: Parameters<typeof PrinterFilters>[0]['values'];
  onFilters: Parameters<typeof PrinterFilters>[0]['onChange'];
  onEdit?: (printer: Printer) => void;
}

function PrinterList({ printers, filters, onFilters, onEdit }: PrinterListProps) {
  const t = useMessages();
  const shown = filterPrinters(printers, filters);
  if (printers.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="labelling.printers.empty" />;
  }
  return (
    <PlanTableCard
      label={t('labelling.printers.list')}
      toolbar={<PrinterFilters values={filters} onChange={onFilters} />}
    >
      {shown.length === 0 ? (
        <EmptyState kind="no-match" titleKey="labelling.printers.noMatch" />
      ) : (
        <PrinterTable printers={shown} onEdit={onEdit} />
      )}
    </PlanTableCard>
  );
}

interface PrinterBodyProps extends Omit<PrinterListProps, 'printers'> {
  read: ReturnType<typeof usePrinters>['state'];
  onRetry: () => void;
}

/** The loading and failed states, or the list. */
function PrinterBody({ read, onRetry, ...list }: PrinterBodyProps) {
  const t = useMessages();
  if (read.kind === 'loading') {
    return <LoadingState />;
  }
  if (read.kind === 'failed') {
    return (
      <ErrorState
        titleKey="list.error.load"
        titleVars={{ Entity: t('labelling.printers.title') }}
        onRetry={onRetry}
      />
    );
  }
  return <PrinterList printers={read.printers} {...list} />;
}
