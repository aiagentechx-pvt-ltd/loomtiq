import type { InspectionUnitView } from '@loomtiq/contracts';
import {
  Button,
  ChoiceTiles,
  LookupSelect,
  QuantityField,
  SectionCard,
  Stack,
  unitSymbol,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { ALONG_FIELD_NAME, useAddDefect, useDefectDraft, type DefectDraft } from './defect-draft';
import type { DefectEntry } from './use-capture-commands';
import type { DefectCatalogue } from './use-inspection-run';

/** The severity classes the defect takes, as large tiles. */
export function SeverityTiles({ draft, isOpen }: { draft: DefectDraft; isOpen: boolean }) {
  const t = useMessages();
  return (
    <ChoiceTiles
      aria-label={t('inspection.capture.defect.severity')}
      size="large"
      value={draft.severityClass}
      items={draft.allowed.map(({ code, label, hint }) => ({
        key: code,
        title: label,
        description: hint ?? undefined,
        disabled: !isOpen,
      }))}
      onChange={draft.setSeverityPick}
    />
  );
}

interface DefectTilesProps {
  draft: DefectDraft;
  zones: DefectCatalogue['zones'];
  isOpen: boolean;
}

/** The severity classes the defect takes and the zones, each as large tiles. */
function DefectTiles({ draft, zones, isOpen }: DefectTilesProps) {
  const t = useMessages();
  return (
    <>
      <span className="lq-field-label">{t('inspection.capture.defect.severity')}</span>
      <SeverityTiles draft={draft} isOpen={isOpen} />
      <span className="lq-field-label">{t('inspection.capture.defect.zone')}</span>
      <ChoiceTiles
        aria-label={t('inspection.capture.defect.zone')}
        size="large"
        value={draft.zoneCode}
        items={zones.map(({ code, label }) => ({ key: code, title: label, disabled: !isOpen }))}
        onChange={draft.setZoneCode}
      />
    </>
  );
}

export interface AddDefectCardProps {
  unit: InspectionUnitView;
  catalogue: DefectCatalogue;
  /** The length unit a position along the unit is given in: the standard's. Null when the setup no longer lists the standard. */
  alongUnit: string | null;
  canAdd: boolean;
  /** True when the defect is recorded; the card keeps what was entered when it is not. */
  onAdd: (entry: DefectEntry) => Promise<boolean>;
}

/** The position, zone, defect and severity of one defect. Enter in the position field adds it. */
export function AddDefectCard({ unit, catalogue, alongUnit, canAdd, onAdd }: AddDefectCardProps) {
  const t = useMessages();
  const draft = useDefectDraft(catalogue);
  const { isOpen, isReady, add, addOnEnter } = useAddDefect({
    unit,
    draft,
    alongUnit,
    canAdd,
    onAdd,
  });

  return (
    <SectionCard title={t('inspection.capture.defect.addTitle')}>
      <form
        noValidate
        aria-label={t('inspection.capture.defect.addTitle')}
        onSubmit={(event) => event.preventDefault()}
        onKeyDown={addOnEnter}
      >
        <Stack gap="small">
          {alongUnit === null ? null : (
            <QuantityField
              labelKey="inspection.capture.defect.along"
              name={ALONG_FIELD_NAME}
              value={draft.alongText}
              unitId={alongUnit}
              units={[{ value: alongUnit, label: unitSymbol(alongUnit) }]}
              readOnly={!isOpen}
              onChange={draft.setAlongText}
            />
          )}
          <LookupSelect
            labelKey="inspection.capture.defect.defect"
            name="defect"
            value={draft.defectCode}
            options={catalogue.defects.map(({ code, label }) => ({ value: code, label }))}
            disabled={!isOpen}
            onChange={draft.setDefectChoice}
          />
          <DefectTiles draft={draft} zones={catalogue.zones} isOpen={isOpen} />
          <div className="lq-page-actions">
            <Button primary disabled={!isReady} onClick={() => void add()}>
              {t('inspection.capture.defect.add')}
            </Button>
          </div>
        </Stack>
      </form>
    </SectionCard>
  );
}
