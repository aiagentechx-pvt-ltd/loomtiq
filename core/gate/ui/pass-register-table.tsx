import type { GatePassRegisterRow, GatePassState } from '@loomtiq/contracts';
import { StatusChip, textOrDash, type ChipTone } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

const stateLooks = {
  issued: { tone: 'info', wordKey: 'gate.register.state.issued' },
  on_site: { tone: 'warning', wordKey: 'gate.register.state.onSite' },
  left: { tone: 'success', wordKey: 'gate.register.state.left' },
  cancelled: { tone: 'neutral', wordKey: 'gate.register.state.cancelled' },
} as const satisfies Record<GatePassState, { tone: ChipTone; wordKey: MessageKey }>;

export function PassStateChip({ state }: { state: GatePassState }) {
  const t = useMessages();
  const look = stateLooks[state];
  return (
    <StatusChip tone={look.tone} dot>
      {t(look.wordKey)}
    </StatusChip>
  );
}

function PassHeaders() {
  const t = useMessages();
  return (
    <tr>
      <th scope="col">{t('gate.register.column.number')}</th>
      <th scope="col">{t('gate.register.column.direction')}</th>
      <th scope="col">{t('gate.register.column.vehicle')}</th>
      <th scope="col">{t('gate.register.column.party')}</th>
      <th scope="col">{t('gate.register.column.document')}</th>
      <th scope="col">{t('gate.register.column.state')}</th>
    </tr>
  );
}

interface PassTableRowProps {
  row: GatePassRegisterRow;
  isSelected: boolean;
  onSelect: (gatePassId: string) => void;
}

function PassTableRow({ row, isSelected, onSelect }: PassTableRowProps) {
  const t = useMessages();
  const select = () => {
    onSelect(row.gatePassId);
  };
  return (
    <tr aria-selected={isSelected ? true : undefined} onClick={select}>
      <td>
        {/* Tabbing to a number selects its row, so the card beside the table follows the keyboard. */}
        <button type="button" className="lq-code-link" onFocus={select}>
          {row.number}
        </button>
      </td>
      <td>{t(`gate.register.direction.${row.direction}`)}</td>
      <td>{row.vehicleRef}</td>
      <td>{row.partyName}</td>
      <td>{textOrDash(row.document.number)}</td>
      <td>
        <PassStateChip state={row.state} />
      </td>
    </tr>
  );
}

export interface PassRegisterTableProps {
  rows: readonly GatePassRegisterRow[];
  /** The pass the card shows. */
  selectedId: string | null;
  onSelect: (gatePassId: string) => void;
}

/** One row per gate pass, newest issued first; a click selects it. */
export function PassRegisterTable({ rows, selectedId, onSelect }: PassRegisterTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('gate.register.title')}>
      <thead>
        <PassHeaders />
      </thead>
      <tbody>
        {rows.map((row) => (
          <PassTableRow
            key={row.gatePassId}
            row={row}
            isSelected={row.gatePassId === selectedId}
            onSelect={onSelect}
          />
        ))}
      </tbody>
    </table>
  );
}
