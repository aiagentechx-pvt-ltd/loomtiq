import { integrationLimits } from '@loomtiq/contracts';
import { ChoiceTiles, NumberField, SectionCard, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { AdapterSettingsForm } from './adapter-settings-form';
import type { ConnectionDraft } from './connection-draft';
import type { Adapter } from './integration-api';
import { catalogueText } from './integration-words';

export interface SetupCardProps {
  draft: ConnectionDraft;
  /** By field path: `name`, `settings.folder`. */
  errors: Record<string, string>;
  onChange: (values: Partial<ConnectionDraft>) => void;
}

interface AdapterCardProps extends SetupCardProps {
  adapters: readonly Adapter[];
  /** A saved connection keeps its adapter. */
  isSaved: boolean;
}

/** The installed adapters. Another choice starts the adapter's own fields empty. */
export function AdapterCard({ adapters, isSaved, draft, errors, onChange }: AdapterCardProps) {
  const t = useMessages();
  return (
    <SectionCard
      title={t('integration.setup.adapter.title')}
      headerEnd={isSaved ? t('integration.setup.adapter.fixed') : undefined}
    >
      <ChoiceTiles
        aria-label={t('integration.setup.adapter.title')}
        items={adapters.map(({ adapterKey, labelKey }) => ({
          key: adapterKey,
          title: catalogueText(labelKey, t, adapterKey),
          disabled: isSaved && adapterKey !== draft.adapterKey,
        }))}
        value={draft.adapterKey}
        onChange={(adapterKey) => {
          if (adapterKey !== draft.adapterKey) {
            onChange({ adapterKey, settings: {} });
          }
        }}
      />
      {errors['adapterKey'] ? <p className="lq-field-error">{errors['adapterKey']}</p> : null}
    </SectionCard>
  );
}

export function ConnectionSettingsCard({
  adapter,
  ...form
}: SetupCardProps & { adapter: Adapter | undefined }) {
  const t = useMessages();
  return (
    <SectionCard title={t('integration.setup.connection.title')}>
      {adapter === undefined ? (
        <p className="lq-section-note">{t('integration.setup.connection.chooseFirst')}</p>
      ) : (
        <AdapterSettingsForm adapter={adapter} {...form} />
      )}
    </SectionCard>
  );
}

export function RetryCard({ draft, errors, onChange }: SetupCardProps) {
  const t = useMessages();
  return (
    <SectionCard title={t('integration.setup.retry.title')}>
      <div className="lq-form-grid">
        <TextField
          name="retryWaitsMinutes"
          labelKey="integration.setup.retry.waits"
          hint={t('integration.setup.retry.waitsHint')}
          required
          value={draft.retryWaits}
          error={errors['retryWaitsMinutes']}
          onChange={(retryWaits) => onChange({ retryWaits })}
        />
        <NumberField
          name="sendsInParallelMax"
          labelKey="integration.setup.retry.sendsInParallel"
          stepper
          required
          min={1}
          max={integrationLimits.sendsInParallelMax}
          value={draft.sendsInParallelMax}
          error={errors['sendsInParallelMax']}
          onChange={(sendsInParallelMax) => onChange({ sendsInParallelMax })}
        />
      </div>
    </SectionCard>
  );
}
