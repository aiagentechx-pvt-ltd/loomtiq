import { useState, type KeyboardEvent } from 'react';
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
import type { DefectEntry } from './use-capture-commands';
import type { DefectCatalogue } from './use-inspection-run';

const ALONG_FIELD_NAME = 'along';
const NOTHING_CHOSEN = '';

type SeverityClass = DefectCatalogue['severityClasses'][number];

/** The classes the defect takes. A defect that takes only one fixes it, so that one is the choice. */
function severityChoice(allowed: readonly SeverityClass[], chosen: string): string {
  const [only, ...others] = allowed;
  if (only !== undefined && others.length === 0) return only.code;
  return allowed.some((candidate) => candidate.code === chosen) ? chosen : NOTHING_CHOSEN;
}

interface DefectDraft {
  alongText: string;
  setAlongText: (text: string) => void;
  zoneCode: string;
  setZoneCode: (code: string) => void;
  defectCode: string;
  setDefectChoice: (code: string) => void;
  allowed: readonly SeverityClass[];
  severityClass: string;
  setSeverityPick: (code: string) => void;
}

/** What the inspector has entered. The severity follows the defect: it is reset to what that defect takes. */
function useDefectDraft(catalogue: DefectCatalogue): DefectDraft {
  const [alongText, setAlongText] = useState('');
  const [zoneCode, setZoneCode] = useState(NOTHING_CHOSEN);
  const [defectChoice, setDefectChoice] = useState<string | null>(null);
  const [severityPick, setSeverityPick] = useState(NOTHING_CHOSEN);
  const defectCode = defectChoice ?? catalogue.defects[0]?.code ?? NOTHING_CHOSEN;
  const defect = catalogue.defects.find((candidate) => candidate.code === defectCode);
  const allowed = catalogue.severityClasses.filter((candidate) =>
    defect?.severityClasses.includes(candidate.code),
  );
  return {
    alongText,
    setAlongText,
    zoneCode,
    setZoneCode,
    defectCode,
    setDefectChoice,
    allowed,
    severityClass: severityChoice(allowed, severityPick),
    setSeverityPick,
  };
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

/** The defect as the command carries it: nothing chosen in a field is null, not an empty text. */
function entryOf(
  unit: InspectionUnitView,
  draft: DefectDraft,
  alongUnit: string | null,
): DefectEntry {
  const position = draft.alongText.trim();
  return {
    inspectionUnitId: unit.inspectionUnitId,
    defectCode: draft.defectCode,
    severityClass: draft.severityClass,
    zone: draft.zoneCode === NOTHING_CHOSEN ? null : draft.zoneCode,
    along: position === '' || alongUnit === null ? null : { value: position, unit: alongUnit },
  };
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
  const { alongText, defectCode, severityClass } = draft;
  const isOpen = canAdd && unit.state !== 'finished';
  const isReady = isOpen && severityClass !== NOTHING_CHOSEN;

  async function add() {
    if (!isReady) return;
    const isAdded = await onAdd(entryOf(unit, draft, alongUnit));
    if (isAdded) draft.setAlongText('');
  }

  function addOnEnter(event: KeyboardEvent<HTMLFormElement>) {
    const { target } = event;
    const isPositionField = target instanceof HTMLInputElement && target.name === ALONG_FIELD_NAME;
    if (event.key !== 'Enter' || !isPositionField) return;
    event.preventDefault();
    void add();
  }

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
              value={alongText}
              unitId={alongUnit}
              units={[{ value: alongUnit, label: unitSymbol(alongUnit) }]}
              readOnly={!isOpen}
              onChange={draft.setAlongText}
            />
          )}
          <LookupSelect
            labelKey="inspection.capture.defect.defect"
            name="defect"
            value={defectCode}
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
