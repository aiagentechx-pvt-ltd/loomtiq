import type { GatePassDirection, GatePassRegisterRow } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { FieldCard, HistoryRow, LabelValueGrid, useMobileUi } from '@loomtiq/mobile-ui';
import { branchDateTime } from './pass-words';
import type { PassSheet } from './use-pass-details';

const NO_VALUE = '—';

const factLabels = {
  inbound: { document: 'floor.gate.check.expectedReceipt', packed: 'floor.gate.check.packages' },
  outbound: { document: 'floor.gate.check.dispatch', packed: 'floor.gate.check.units' },
} as const satisfies Record<GatePassDirection, Record<'document' | 'packed', MessageKey>>;

/** Packages of an inbound pass, handling units of an outbound one. */
const packedCount = (packed: PassSheet): number =>
  packed.direction === 'inbound' ? packed.sheet.packageCount : packed.sheet.unitCount;

/** What stands on the pass, with the count its papers give. */
export function FactsCard({
  row,
  packed,
}: {
  row: GatePassRegisterRow;
  packed: PassSheet | undefined;
}) {
  return (
    <FieldCard>
      <LabelValueGrid
        items={[
          { labelKey: 'floor.gate.check.vehicle', text: row.vehicleRef },
          { labelKey: 'floor.gate.check.driver', text: row.driverName },
          {
            labelKey: factLabels[row.direction].document,
            text: row.document.number ?? NO_VALUE,
          },
          { labelKey: 'floor.gate.check.paper', text: row.paperRef ?? NO_VALUE },
          {
            labelKey: factLabels[row.direction].packed,
            text: packed === undefined ? NO_VALUE : String(packedCount(packed)),
          },
          { labelKey: 'floor.gate.check.seal', text: row.sealRef ?? NO_VALUE },
        ]}
      />
    </FieldCard>
  );
}

interface HistoryCardProps {
  row: GatePassRegisterRow;
  timeZone: string | null | undefined;
}

/** When the pass was issued and its vehicle came and left, at the branch. */
export function HistoryCard({ row, timeZone }: HistoryCardProps) {
  const { t } = useMobileUi();
  const events = [
    { labelKey: 'floor.gate.check.issuedAt', at: row.issuedAt },
    { labelKey: 'floor.gate.check.gateInAt', at: row.gateInAt },
    { labelKey: 'floor.gate.check.gateOutAt', at: row.gateOutAt },
  ] as const;
  return (
    <FieldCard labelKey="floor.gate.check.history">
      {events.map(({ labelKey, at }) =>
        at === null ? null : (
          <HistoryRow key={labelKey} text={t(labelKey)} dateText={branchDateTime(at, timeZone)} />
        ),
      )}
    </FieldCard>
  );
}
