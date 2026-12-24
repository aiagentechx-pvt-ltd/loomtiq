import type { AdapterSettingField } from '@loomtiq/contracts';
import { LookupSelect, SwitchField, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ConnectionDraft } from './connection-draft';
import type { Adapter } from './integration-api';
import { catalogueText } from './integration-words';

interface SettingFieldProps {
  field: AdapterSettingField;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}

function SettingField({ field, value, error, onChange }: SettingFieldProps) {
  const t = useMessages();
  const shared = {
    name: `settings.${field.key}`,
    label: catalogueText(field.labelKey, t),
    hint: field.hintKey === null ? undefined : catalogueText(field.hintKey, t),
    required: field.required,
    value,
    error,
    onChange,
  };
  return field.kind === 'choice' ? (
    <LookupSelect
      {...shared}
      options={field.choices.map((choice) => ({ value: choice, label: choice }))}
    />
  ) : (
    <TextField {...shared} />
  );
}

export interface AdapterSettingsFormProps {
  adapter: Adapter;
  draft: ConnectionDraft;
  /** By field path: `name`, `settings.folder`. */
  errors: Record<string, string>;
  onChange: (values: Partial<ConnectionDraft>) => void;
}

/** The connection's name, its sandbox switch, and the fields the adapter asks for. */
export function AdapterSettingsForm({
  adapter,
  draft,
  errors,
  onChange,
}: AdapterSettingsFormProps) {
  const t = useMessages();
  return (
    <>
      <div className="lq-form-grid">
        <TextField
          name="name"
          labelKey="integration.setup.name"
          required
          value={draft.name}
          error={errors['name']}
          onChange={(name) => onChange({ name })}
        />
        {adapter.settingFields.map((field) => (
          <SettingField
            key={field.key}
            field={field}
            value={draft.settings[field.key] ?? ''}
            error={errors[`settings.${field.key}`]}
            onChange={(value) => onChange({ settings: { ...draft.settings, [field.key]: value } })}
          />
        ))}
      </div>
      <SwitchField
        labelKey="integration.setup.sandbox"
        hint={t('integration.setup.sandboxHint')}
        checked={draft.sandbox}
        onChange={(sandbox) => onChange({ sandbox })}
      />
    </>
  );
}
