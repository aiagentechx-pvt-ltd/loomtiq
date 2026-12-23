import { placeRuleLimits } from '@loomtiq/contracts';
import {
  FormDialog,
  InlineAlert,
  NumberField,
  Select,
  Stack,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { PlaceRuleApi } from './http-place-rule-api';
import type { PlaceRuleDraft } from './place-rule-draft';
import { noZoneValue, useSavePlaceRule } from './use-save-place-rule';

export interface PlaceRuleDialogProps {
  api: PlaceRuleApi;
  rule: PlaceRuleDraft;
  /** The zones the pack offers, with their words. */
  zones: readonly SelectOption<string>[];
  onClose: () => void;
  /** Runs once the rule is saved, before the dialog closes. */
  onSaved: () => void;
  /** Reads the rules again, for a person whose version is old. */
  onReload: () => void;
}

function PlaceRuleFields({
  zones,
  zone,
  capacity,
  isLocked,
  onZoneChange,
  onCapacityChange,
}: {
  zones: readonly SelectOption<string>[];
  zone: string;
  capacity: number | null;
  isLocked: boolean;
  onZoneChange: (zone: string) => void;
  onCapacityChange: (capacity: number | null) => void;
}) {
  const t = useMessages();
  const zoneOptions: SelectOption<string>[] = [
    { value: noZoneValue, label: t('inventory.placeRules.zone.none') },
    ...zones,
  ];
  return (
    <Stack gap="small">
      <div className="lq-field">
        <label className="lq-field-label" htmlFor="place-rule-zone">
          {t('inventory.placeRules.dialog.zone')}
        </label>
        <Select
          id="place-rule-zone"
          aria-label={t('inventory.placeRules.dialog.zone')}
          value={zone}
          options={zoneOptions}
          disabled={isLocked}
          onChange={onZoneChange}
        />
      </div>
      <NumberField
        labelKey="inventory.placeRules.dialog.capacity"
        name="capacityUnits"
        optional
        value={capacity}
        readOnly={isLocked}
        min={1}
        max={placeRuleLimits.capacityUnitsMax}
        hint={t('inventory.placeRules.dialog.capacityHint')}
        onChange={onCapacityChange}
      />
    </Stack>
  );
}

/** Sets one place's zone and capacity, on the version the list returned. */
export function PlaceRuleDialog({
  api,
  rule,
  zones,
  onClose,
  onSaved,
  onReload,
}: PlaceRuleDialogProps) {
  const t = useMessages();
  const save = useSavePlaceRule({ api, rule, onSaved });

  return (
    <FormDialog
      open
      title={t('inventory.placeRules.dialog.title', { code: rule.code })}
      confirmLabel={t('inventory.placeRules.dialog.save')}
      busy={save.isBusy}
      confirmDisabled={save.failure?.isStale === true}
      onConfirm={() => void save.confirm()}
      onCancel={onClose}
    >
      {save.failure === null ? null : (
        <InlineAlert
          tone="error"
          title={save.failure.words}
          action={
            save.failure.isStale
              ? { label: t('inventory.placeRules.dialog.reload'), onClick: onReload, button: true }
              : undefined
          }
        />
      )}
      {rule.version === null ? (
        <p className="lq-section-note">{t('inventory.placeRules.dialog.firstRule')}</p>
      ) : null}
      <PlaceRuleFields
        zones={zones}
        zone={save.zone}
        capacity={save.capacity}
        isLocked={save.isLocked}
        onZoneChange={save.setZone}
        onCapacityChange={save.setCapacity}
      />
    </FormDialog>
  );
}
