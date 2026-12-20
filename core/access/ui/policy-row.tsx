import { Button, NumberField, StatusChip, SwitchField, type ChipTone } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { FIELD_HELP } from './policy-look';
import type { PolicyField } from './policy-groups';
import type { PolicySource, PolicyView } from './policy-api';

const SOURCE: Record<PolicySource, { key: MessageKey; tone: ChipTone }> = {
  application: { key: 'access.policy.source.application', tone: 'info' },
  customer: { key: 'access.policy.source.customer', tone: 'success' },
  default: { key: 'access.policy.source.default', tone: 'neutral' },
};

type PolicyValue = number | boolean;

/** What stands beside a value: the change in progress, or where the saved value comes from. */
function RowSource({
  removing,
  changed,
  source,
}: {
  removing: boolean;
  changed: boolean;
  source: PolicySource;
}) {
  const t = useMessages();
  if (removing) {
    return <span className="lq-changed-label">{t('access.policy.inheritOnSave')}</span>;
  }
  if (changed) {
    return <span className="lq-changed-label">{t('conflict.changed')}</span>;
  }
  return <StatusChip tone={SOURCE[source].tone}>{t(SOURCE[source].key)}</StatusChip>;
}

interface RowControlProps {
  field: PolicyField;
  shown: PolicyValue | undefined;
  frozen: boolean;
  error: string | undefined;
  onChange: (value: PolicyValue) => void;
}

/** A stepper with its unit for a number, a switch for a yes or no. */
function RowControl({ field, shown, frozen, error, onChange }: RowControlProps) {
  const t = useMessages();
  const id = `policy-${field.name}`;
  const hintKey = field.turnedOffReasonKey ?? FIELD_HELP[field.name];
  const hint = hintKey ? t(hintKey) : undefined;
  if (field.kind === 'boolean') {
    return (
      <SwitchField
        id={id}
        labelKey={field.labelKey}
        checked={shown === true}
        disabled={frozen || field.turnedOffReasonKey !== undefined}
        error={error}
        hint={hint}
        onChange={onChange}
      />
    );
  }
  return (
    <NumberField
      id={id}
      name={field.name}
      labelKey={field.labelKey}
      stepper
      min={field.range?.min}
      max={field.range?.max}
      unitKey={field.unitKey}
      value={typeof shown === 'number' && !Number.isNaN(shown) ? shown : null}
      readOnly={frozen || field.turnedOffReasonKey !== undefined}
      error={error}
      hint={hint}
      onChange={(value) => {
        onChange(value ?? Number.NaN);
      }}
    />
  );
}

export interface PolicyRowProps {
  field: PolicyField;
  /** What the API sent for this value; absent when it did not send it. */
  entry: PolicyView['values'][string] | undefined;
  /** The value on screen: the change in progress, or what is saved. */
  shown: PolicyValue | undefined;
  changed: boolean;
  /** The override is being removed, so the level above applies after saving. */
  removing: boolean;
  readOnly: boolean;
  error: string | undefined;
  /** Where a value set on this level comes from, so "use the level above" is offered only for it. */
  ownSource: PolicySource;
  onChange: (value: PolicyValue | null) => void;
}

/** One value: the control that changes it, and where it comes from. */
export function PolicyRow({
  field,
  entry,
  shown,
  changed,
  removing,
  readOnly,
  error,
  ownSource,
  onChange,
}: PolicyRowProps) {
  const t = useMessages();
  const label = t(field.labelKey);
  if (!entry) {
    return (
      <div role="group" aria-label={label} data-field={field.name} className="lq-policy-row">
        <p className="lq-section-note">
          {label}: {t('access.policy.unavailable')}
        </p>
      </div>
    );
  }
  const canInherit =
    !readOnly && !field.turnedOffReasonKey && entry.source === ownSource && !removing;
  return (
    <div
      role="group"
      aria-label={label}
      data-field={field.name}
      className={changed ? 'lq-policy-row lq-changed' : 'lq-policy-row'}
    >
      <div className="lq-policy-field">
        <RowControl
          field={field}
          shown={shown}
          frozen={readOnly || removing}
          error={error}
          onChange={onChange}
        />
      </div>
      <div className="lq-policy-source">
        <RowSource removing={removing} changed={changed} source={entry.source} />
        {canInherit ? (
          <Button
            kind="link"
            onClick={() => {
              onChange(null);
            }}
          >
            {t(
              ownSource === 'application'
                ? 'access.policy.useCustomer'
                : 'access.policy.useDefault',
            )}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
