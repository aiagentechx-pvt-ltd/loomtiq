import { useState, type KeyboardEvent } from 'react';
import type { InspectionUnitView } from '@loomtiq/contracts';
import type { DefectPhoto, PendingPhoto } from '@loomtiq/quality/ui';
import type { DefectEntry } from './use-capture-commands';
import type { DefectCatalogue } from './use-inspection-run';

export const ALONG_FIELD_NAME = 'along';
const NOTHING_CHOSEN = '';

type SeverityClass = DefectCatalogue['severityClasses'][number];

/** The classes the defect takes. A defect that takes only one fixes it, so that one is the choice. */
function severityChoice(allowed: readonly SeverityClass[], chosen: string): string {
  const [only, ...others] = allowed;
  if (only !== undefined && others.length === 0) return only.code;
  return allowed.some((candidate) => candidate.code === chosen) ? chosen : NOTHING_CHOSEN;
}

export interface DefectDraft {
  alongText: string;
  setAlongText: (text: string) => void;
  zoneCode: string;
  setZoneCode: (code: string) => void;
  defectCode: string;
  setDefectChoice: (code: string) => void;
  allowed: readonly SeverityClass[];
  severityClass: string;
  setSeverityPick: (code: string) => void;
  photos: readonly DefectPhoto[];
  setPhotos: (photos: readonly DefectPhoto[]) => void;
  /** Why the defect waits for a picked photo, or null. */
  pendingPhoto: PendingPhoto | null;
  setPendingPhoto: (pending: PendingPhoto | null) => void;
  /** How many defects were added from this draft; the photo control starts anew for each. */
  addedCount: number;
  /** Clears what belongs to one defect only; the zone, the defect and the points stay for the next. */
  clearAdded: () => void;
}

/** What the inspector has entered. The severity follows the defect: it is reset to what that defect takes. */
export function useDefectDraft(catalogue: DefectCatalogue): DefectDraft {
  const [alongText, setAlongText] = useState('');
  const [zoneCode, setZoneCode] = useState(NOTHING_CHOSEN);
  const [defectChoice, setDefectChoice] = useState<string | null>(null);
  const [severityPick, setSeverityPick] = useState(NOTHING_CHOSEN);
  const [photos, setPhotos] = useState<readonly DefectPhoto[]>([]);
  const [pendingPhoto, setPendingPhoto] = useState<PendingPhoto | null>(null);
  const [addedCount, setAddedCount] = useState(0);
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
    photos,
    setPhotos,
    pendingPhoto,
    setPendingPhoto,
    addedCount,
    clearAdded: () => {
      setAlongText('');
      setPhotos([]);
      setAddedCount((count) => count + 1);
    },
  };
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
    photoFileIds: draft.photos.map((photo) => photo.id),
  };
}

interface AddDefectInput {
  unit: InspectionUnitView;
  draft: DefectDraft;
  alongUnit: string | null;
  canAdd: boolean;
  onAdd: (entry: DefectEntry) => Promise<boolean>;
}

/** Whether the draft can be added, and the two ways to add it: the button and Enter in the position field. */
export function useAddDefect({ unit, draft, alongUnit, canAdd, onAdd }: AddDefectInput) {
  const isOpen = canAdd && unit.state !== 'finished';
  const isReady = isOpen && draft.severityClass !== NOTHING_CHOSEN && draft.pendingPhoto === null;

  async function add() {
    if (!isReady) return;
    const isAdded = await onAdd(entryOf(unit, draft, alongUnit));
    if (isAdded) draft.clearAdded();
  }

  function addOnEnter(event: KeyboardEvent<HTMLFormElement>) {
    const { target } = event;
    const isPositionField = target instanceof HTMLInputElement && target.name === ALONG_FIELD_NAME;
    if (event.key !== 'Enter' || !isPositionField) return;
    event.preventDefault();
    void add();
  }

  return { isOpen, isReady, add, addOnEnter };
}
