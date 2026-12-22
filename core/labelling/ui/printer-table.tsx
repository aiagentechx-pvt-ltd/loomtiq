import type { Printer } from '@loomtiq/contracts';
import { Button, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface PrinterTableProps {
  printers: readonly Printer[];
  /** Without it the rows have no Edit button. */
  onEdit?: (printer: Printer) => void;
}

function PrinterRow({
  printer,
  onEdit,
}: {
  printer: Printer;
  onEdit?: (printer: Printer) => void;
}) {
  const t = useMessages();
  return (
    <tr>
      <th scope="row">{printer.name}</th>
      <td>{printer.host}</td>
      <td>{t('labelling.printers.size', { width: printer.widthMm, height: printer.heightMm })}</td>
      <td>{t('labelling.printers.dpi', { dpi: printer.dpi })}</td>
      <td>
        <StatusChip tone={printer.active ? 'success' : 'neutral'} dot>
          {t(printer.active ? 'labelling.printers.state.on' : 'labelling.printers.state.off')}
        </StatusChip>
      </td>
      <td>
        {onEdit ? (
          <Button
            kind="link"
            icon="edit"
            aria-label={t('labelling.printers.editNamed', { name: printer.name })}
            onClick={() => {
              onEdit(printer);
            }}
          >
            {t('labelling.printers.edit')}
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

/** Each printer with its name, address, label size, resolution and state. */
export function PrinterTable({ printers, onEdit }: PrinterTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('labelling.printers.list')}>
      <thead>
        <tr>
          <th scope="col">{t('labelling.printers.column.name')}</th>
          <th scope="col">{t('labelling.printers.column.address')}</th>
          <th scope="col">{t('labelling.printers.column.size')}</th>
          <th scope="col">{t('labelling.printers.column.resolution')}</th>
          <th scope="col">{t('labelling.printers.column.state')}</th>
          <th scope="col">
            <span className="lq-sr-only">{t('labelling.printers.column.actions')}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {printers.map((printer) => (
          <PrinterRow key={printer.id} printer={printer} onEdit={onEdit} />
        ))}
      </tbody>
    </table>
  );
}
