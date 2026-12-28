import { useState, type CSSProperties } from 'react';
import type { InspectionUnitView } from '@loomtiq/contracts';
import type { QualityInspectionApi } from '@loomtiq/quality/ui';
import { Button, QuantityField, SectionCard, Stack, unitSymbol } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { ALONG_FIELD_NAME, useAddDefect, useDefectDraft, type DefectDraft } from './defect-draft';
import { DraftPhotos } from './draft-photos';
import { TapTiles } from './tap-tiles';
import type { DefectEntry } from './use-capture-commands';
import type { DefectCatalogue } from './use-inspection-run';

const POINT_COLUMNS = 4;
const DEFECT_COLUMNS = 4;
const ZONE_COLUMNS = 5;
/** Two rows of defects fit the card; a longer catalogue shows one fewer and a More tile. */
const DEFECTS_SHOWN = 8;
const ACTION_GAP = 10;

const actionsStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: ACTION_GAP,
};

interface PadTilesProps {
  draft: DefectDraft;
  catalogue: DefectCatalogue;
  isOpen: boolean;
}

interface PadProps extends PadTilesProps {
  alongUnit: string | null;
}

/** The defects as tiles: all of them, or the first rows and a More tile when the catalogue is long. */
function DefectTiles({ draft, catalogue, isOpen }: PadTilesProps) {
  const t = useMessages();
  const [isExpanded, setIsExpanded] = useState(false);
  const isLong = catalogue.defects.length > DEFECTS_SHOWN;
  const shown =
    isLong && !isExpanded ? catalogue.defects.slice(0, DEFECTS_SHOWN - 1) : catalogue.defects;
  return (
    <TapTiles
      aria-label={t('inspection.capture.defect.defect')}
      columns={DEFECT_COLUMNS}
      value={draft.defectCode}
      items={shown.map(({ code, label }) => ({ key: code, title: label, disabled: !isOpen }))}
      onChange={draft.setDefectChoice}
      more={
        isLong && !isExpanded
          ? { label: t('inspection.capture.tablet.more'), onClick: () => setIsExpanded(true) }
          : undefined
      }
    />
  );
}

/** The points a defect takes with its position, the defect itself and the zone across the width, each a card of large tiles. */
function PadCards({ draft, catalogue, isOpen, alongUnit }: PadProps) {
  const t = useMessages();
  return (
    <>
      <SectionCard title={t('inspection.capture.tablet.points')}>
        <Stack gap="small">
          <TapTiles
            aria-label={t('inspection.capture.defect.severity')}
            columns={POINT_COLUMNS}
            value={draft.severityClass}
            items={draft.allowed.map(({ code, label, hint }) => ({
              key: code,
              title: label,
              hint: hint ?? undefined,
              disabled: !isOpen,
            }))}
            onChange={draft.setSeverityPick}
          />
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
        </Stack>
      </SectionCard>
      <SectionCard title={t('inspection.capture.defect.defect')}>
        <DefectTiles draft={draft} catalogue={catalogue} isOpen={isOpen} />
      </SectionCard>
      <SectionCard title={t('inspection.capture.defect.zone')}>
        <TapTiles
          aria-label={t('inspection.capture.defect.zone')}
          columns={ZONE_COLUMNS}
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
  api: Pick<QualityInspectionApi, 'uploadPhoto'>;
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
  api,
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
      <Stack gap="small">
        <PadCards draft={draft} catalogue={catalogue} isOpen={isOpen} alongUnit={alongUnit} />
        <div style={actionsStyle}>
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
        {/* Below the buttons, so that a list of photos never pushes Save defect off the screen. */}
        <DraftPhotos api={api} unit={unit} draft={draft} canAdd={canAdd} />
      </Stack>
    </form>
  );
}
