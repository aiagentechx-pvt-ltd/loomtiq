import type { Unloading } from '@loomtiq/contracts';
import { ActivityList, Button, DisabledReason, SectionCard, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { unloadingActivityRows } from './receiving-activity';

interface ReceivingSideColumnProps {
  unloading: Unloading;
  /** Without it the button is drawn turned off, with its reason. */
  onPrintLabels?: () => void;
}

function PrintLabelsAction({ onPrintLabels }: { onPrintLabels?: () => void }) {
  const t = useMessages();
  if (onPrintLabels === undefined) {
    return (
      <DisabledReason reason={t('purchasing.receiving.tags.reason')}>
        {t('purchasing.receiving.tags.print')}
      </DisabledReason>
    );
  }
  return <Button onClick={onPrintLabels}>{t('purchasing.receiving.tags.print')}</Button>;
}

/** The receiving screen's aside: the parts with no data yet are slots that say why. */
export function ReceivingSideColumn({ unloading, onPrintLabels }: ReceivingSideColumnProps) {
  const t = useMessages();
  return (
    <Stack>
      <SectionCard title={t('purchasing.receiving.pallets.title')}>
        <DisabledReason reason={t('purchasing.receiving.pallets.reason')}>
          {t('purchasing.receiving.pallets.close')}
        </DisabledReason>
      </SectionCard>
      <SectionCard title={t('purchasing.receiving.tags.title')}>
        <PrintLabelsAction onPrintLabels={onPrintLabels} />
      </SectionCard>
      <SectionCard title={t('purchasing.receiving.picks.title')}>
        <DisabledReason reason={t('purchasing.receiving.picks.reason')}>
          {t('purchasing.receiving.picks.sampling')}
        </DisabledReason>
      </SectionCard>
      <SectionCard title={t('purchasing.receiving.dimensions.title')}>
        <p className="lq-section-note">{t('purchasing.receiving.dimensions.notSet')}</p>
      </SectionCard>
      <SectionCard title={t('purchasing.receiving.activity.title')}>
        <ActivityList rows={unloadingActivityRows(unloading.events, t)} />
      </SectionCard>
    </Stack>
  );
}
