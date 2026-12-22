import type { InspectionUnitView } from '@loomtiq/contracts';
import {
  Button,
  ChoiceTiles,
  QuantityField,
  SectionCard,
  Stack,
  unitSymbol,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { ALONG_FIELD_NAME, useAddDefect, useDefectDraft, type DefectDraft } from './defect-draft';
import { SeverityTiles } from './add-defect-card';
import type { DefectEntry } from './use-capture-commands';
import type { DefectCatalogue } from './use-inspection-run';

interface PadTilesProps {
  draft: DefectDraft;
  catalogue: DefectCatalogue;
  isOpen: boolean;
}

/** The points a defect takes, the defect itself and the zone across the width, each a card of large tiles. */
function PadTiles({ draft, catalogue, isOpen }: PadTilesProps) {
  const t = useMessages();
  return (
    <>
      <SectionCard title={t('inspection.capture.tablet.points')}>
        <SeverityTiles draft={draft} isOpen={isOpen} />
      </SectionCard>
      <SectionCard title={t('inspection.capture.defect.defect')}>
        <ChoiceTiles
          aria-label={t('inspection.capture.defect.defect')}
          size="large"
          value={draft.defectCode}
          items={catalogue.defects.map(({ code, label }) => ({
            key: code,
            title: label,
            disabled: !isOpen,
          }))}
          onChange={draft.setDefectChoice}
        />
      </SectionCard>
      <SectionCard title={t('inspection.capture.defect.zone')}>
        <ChoiceTiles
          aria-label={t('inspection.capture.defect.zone')}
          size="large"
          value={draft.zoneCode}
          items={catalogue.zones.map(({ code, label }) => ({
            key: code,
            title: label,
            disabled: !isOpen,
          }))}
          onChange={draft.setZoneCode}
        />
      </SectionCard>
    </>
  );
}

export interface TabletDefectPadProps {
  unit: InspectionUnitView;
  catalogue: DefectCatalogue;
  /** The length unit a position along the unit is given in: the standard's. Null when the setup no longer lists the standard. */
  alongUnit: string | null;
  canAdd: boolean;
  /** True when the defect is recorded; the pad keeps what was entered when it is not. */
  onAdd: (entry: DefectEntry) => Promise<boolean>;
  /** Voids the newest defect of the unit. */
  onUndoLast: (lineId: string) => void;
}

/** The touch form of a defect: tiles for the points, the defect and the zone, with Undo last and Save defect. */
export function TabletDefectPad({
  unit,
  catalogue,
  alongUnit,
  canAdd,
  onAdd,
  onUndoLast,
}: TabletDefectPadProps) {
  const t = useMessages();
  const draft = useDefectDraft(catalogue);
  const { isOpen, isReady, add, addOnEnter } = useAddDefect({
    unit,
    draft,
    alongUnit,
    canAdd,
    onAdd,
  });
  const lastLine = unit.defects.at(-1);
  return (
    <form
      noValidate
      aria-label={t('inspection.capture.defect.addTitle')}
      onSubmit={(event) => event.preventDefault()}
      onKeyDown={addOnEnter}
    >
      <Stack>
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
        <PadTiles draft={draft} catalogue={catalogue} isOpen={isOpen} />
        <div className="lq-page-actions">
          <Button
            disabled={!isOpen || lastLine === undefined}
            onClick={() => lastLine !== undefined && onUndoLast(lastLine.lineId)}
          >
            {t('inspection.capture.defect.undoLast')}
          </Button>
          <Button primary disabled={!isReady} onClick={() => void add()}>
            {t('inspection.capture.tablet.save')}
          </Button>
        </div>
      </Stack>
    </form>
  );
}
