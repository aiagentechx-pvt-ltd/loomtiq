import type { labelKinds, labelSubjectKinds } from '@loomtiq/contracts';

export type LabelKind = (typeof labelKinds)[number];
export type LabelSubjectKind = (typeof labelSubjectKinds)[number];

/**
 * The subjects each label kind is printed for. A unit label serves a received unit and a declared
 * package before it is received; a bin label holds a place's path (ADR-0033 D6). Issued pallet
 * codes are printed by their own command.
 */
const SUBJECT_KINDS_OF: Record<LabelKind, readonly LabelSubjectKind[]> = {
  unit_face: ['handling_unit', 'declared_package'],
  unit_end: ['handling_unit', 'declared_package'],
  pallet: ['handling_unit'],
  bin: ['place'],
};

export function isKindForSubject(kind: LabelKind, subjectKind: LabelSubjectKind): boolean {
  return SUBJECT_KINDS_OF[kind].includes(subjectKind);
}
