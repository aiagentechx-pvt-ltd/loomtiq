import type { labelKinds, labelSubjectKinds } from '@loomtiq/contracts';

export type LabelKind = (typeof labelKinds)[number];
export type LabelSubjectKind = (typeof labelSubjectKinds)[number];

/**
 * The subjects each label kind is printed for. A unit label serves a received unit and a declared
 * package before it is received; a bin label holds a place's path (ADR-0033 D6). A pallet label
 * also serves an issued code, which no unit has used yet (ADR-0033 D7).
 */
const SUBJECT_KINDS_OF: Record<LabelKind, readonly LabelSubjectKind[]> = {
  unit_face: ['handling_unit', 'declared_package'],
  unit_end: ['handling_unit', 'declared_package'],
  pallet: ['handling_unit', 'issued_code'],
  bin: ['place'],
};

export function isKindForSubject(kind: LabelKind, subjectKind: LabelSubjectKind): boolean {
  return SUBJECT_KINDS_OF[kind].includes(subjectKind);
}
