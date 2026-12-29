import type { CSSProperties } from 'react';
import type { InspectionUnitView } from '@loomtiq/contracts';
import type { QualityInspectionApi } from '@loomtiq/quality/ui';
import {
  Button,
  ChoiceField,
  LookupSelect,
  QuantityField,
  SectionCard,
  Stack,
  unitSymbol,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { ALONG_FIELD_NAME, useAddDefect, useDefectDraft, type DefectDraft } from './defect-draft';
import { DraftPhotos } from './draft-photos';
import type { DefectEntry } from './use-capture-commands';
import type { DefectCatalogue } from './use-inspection-run';
import { useZoneInitials } from './zone-initials';

const ROW_GAP = 16;
const ALONG_WIDTH = 210;

const rowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'flex-end',
  gap: ROW_GAP,
};

interface DefectChoicesProps {
  draft: DefectDraft;
  catalogue: DefectCatalogue;
  isOpen: boolean;
}

/** The zone across the width, the defect and its points. */
function DefectChoices({ draft, catalogue, isOpen }: DefectChoicesProps) {
  const zoneInitials = useZoneInitials();
  return (
    <>
      <ChoiceField
        labelKey="inspection.capture.defect.position"
        name="zone"
        value={draft.zoneCode}
        options={catalogue.zones.map((zone) => ({ value: zone.code, label: zoneInitials(zone) }))}
        disabled={!isOpen}
        onChange={draft.setZoneCode}
      />
      <LookupSelect
        labelKey="inspection.capture.defect.defect"
        name="defect"
        value={draft.defectCode}
        options={catalogue.defects.map(({ code, label }) => ({ value: code, label }))}
        disabled={!isOpen}
        onChange={draft.setDefectChoice}
      />
      <ChoiceField
        labelKey="inspection.capture.defect.points"
        name="severity"
        value={draft.severityClass}
        options={draft.allowed.map(({ code, label }) => ({ value: code, label }))}
        disabled={!isOpen}
        onChange={draft.setSeverityPick}
      />
    </>
  );
}

export interface AddDefectCardProps {
  api: Pick<QualityInspectionApi, 'uploadPhoto'>;
  unit: InspectionUnitView;
  catalogue: DefectCatalogue;
  /** The length unit a position along the unit is given in: the standard's. Null when the setup no longer lists the standard. */
  alongUnit: string | null;
  canAdd: boolean;
  /** True when the defect is recorded; the card keeps what was entered when it is not. */
  onAdd: (entry: DefectEntry) => Promise<boolean>;
}

/** One row for a defect: the meter, the zone across the width, the defect and its points. Enter in the meter field adds it. */
export function AddDefectCard({
  api,
  unit,
  catalogue,
  alongUnit,
  canAdd,
  onAdd,
}: AddDefectCardProps) {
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
        <Stack>
          <div style={rowStyle}>
            {alongUnit === null ? null : (
              <div style={{ width: ALONG_WIDTH }}>
                <QuantityField
                  labelKey="inspection.capture.defect.atMeter"
                  name={ALONG_FIELD_NAME}
                  value={draft.alongText}
                  unitId={alongUnit}
                  units={[{ value: alongUnit, label: unitSymbol(alongUnit) }]}
                  readOnly={!isOpen}
                  onChange={draft.setAlongText}
                />
              </div>
            )}
            <DefectChoices draft={draft} catalogue={catalogue} isOpen={isOpen} />
            <Button primary disabled={!isReady} onClick={() => void add()}>
              {t('inspection.capture.defect.add')}
            </Button>
          </div>
          <DraftPhotos api={api} unit={unit} draft={draft} canAdd={canAdd} />
        </Stack>
      </form>
    </SectionCard>
  );
}
