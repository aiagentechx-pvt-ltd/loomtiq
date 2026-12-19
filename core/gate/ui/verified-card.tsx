import type { ReactNode } from 'react';
import { branchPlainDate, formatPlainDate, InlineAlert, Stack, StatusChip } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { VerifiedPass } from './arrival-scan';

type ArrivalTiming = 'early' | 'onTime' | 'late';

/** By date only: a vehicle expected on an earlier day is late, and one expected later is early. */
function arrivalTiming(expectedDate: string, businessDate: string): ArrivalTiming {
  if (expectedDate === businessDate) return 'onTime';
  return expectedDate < businessDate ? 'late' : 'early';
}

const timingChip = {
  onTime: { tone: 'success', labelKey: 'gate.verified.onTime' },
  early: { tone: 'info', labelKey: 'gate.verified.early' },
  late: { tone: 'warning', labelKey: 'gate.verified.late' },
} as const;

/** The verified gate pass: what it says, how it stands against today, and its check chips (plate photo and RFID are not connected yet). */
export function VerifiedCard({
  verified,
  extraChips,
}: {
  verified: VerifiedPass;
  /** Chips for a check that is connected, such as the seal. They sit between the plate photo and RFID chips. */
  extraChips?: ReactNode;
}) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const { sheet, pass, choice } = verified;
  const { expectedArrivalDate } = sheet.expectedReceipt;
  const timing =
    timingChip[arrivalTiming(expectedArrivalDate, branchPlainDate(new Date(), timeZone))];
  const issuer =
    pass.issuedBy.kind === 'supplier'
      ? t('gate.verified.signedBySupplier')
      : t('gate.verified.issuedBy', { name: pass.issuedBy.name });
  const text = t('gate.verified.found', {
    number: pass.number,
    issuer,
    receipt: choice.expectedReceiptNumber,
    supplier: choice.supplier.name,
    packages: sheet.packageCount,
    vehicle: pass.vehicleRef,
    date: formatPlainDate(expectedArrivalDate),
  });
  return (
    <Stack gap="small">
      <InlineAlert
        tone="success"
        title={text}
        end={<StatusChip tone={timing.tone}>{t(timing.labelKey)}</StatusChip>}
      />
      <ul className="lq-chip-list">
        <li>
          <StatusChip tone="neutral">{t('gate.verified.platePhoto')}</StatusChip>
        </li>
        {extraChips ? <li>{extraChips}</li> : null}
        <li>
          <StatusChip tone="neutral">{t('gate.verified.rfidCount')}</StatusChip>
        </li>
      </ul>
      <p className="lq-section-note">{t('gate.verified.phoneCheck')}</p>
    </Stack>
  );
}
