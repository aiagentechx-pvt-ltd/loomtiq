import type { EmployeeData } from '@loomtiq/contracts';
import { StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export function EmployeeStatusChip({ status }: { status: EmployeeData['status'] }) {
  const t = useMessages();
  return (
    <StatusChip tone={status === 'active' ? 'success' : 'neutral'}>
      {t(status === 'active' ? 'status.active' : 'status.inactive')}
    </StatusChip>
  );
}

/** Nothing when there is no separation. A settlement that does not apply says so. */
export function FnfChip({ separation }: { separation: EmployeeData['separation'] }) {
  const t = useMessages();
  if (!separation) {
    return null;
  }
  if (separation.fnfStatus === 'settled') {
    return <StatusChip tone="success">{t('workforce.chip.fnf.settled')}</StatusChip>;
  }
  if (separation.fnfStatus === 'pending') {
    return <StatusChip tone="warning">{t('workforce.chip.fnf.pending')}</StatusChip>;
  }
  return <StatusChip tone="neutral">{t('workforce.chip.fnf.notApplicable')}</StatusChip>;
}

/** Shown only while a request is open. A fulfilled or cancelled one is history. */
export function AccessChip({ request }: { request: EmployeeData['accessRequest'] }) {
  const t = useMessages();
  if (request?.state !== 'open') {
    return null;
  }
  return <StatusChip tone="info">{t('workforce.chip.access.open')}</StatusChip>;
}
