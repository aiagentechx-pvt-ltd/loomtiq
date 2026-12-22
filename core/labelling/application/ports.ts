import type { AppDatabase } from '@loomtiq/db';
import type { FieldValues, Ipv4Network, PrinterJob, SendOutcome } from '@loomtiq/print';
import type { LabelSubjectKind } from '../domain/label-kind-rules';
import type { ReprintReasonEntry } from '../pack/label-reprint-reasons-topic';
import type { LabelTemplateEntry } from '../pack/label-templates-topic';

/**
 * The deployment's printer networks (ADR-0033 D3), read by the host from its environment. Never
 * tenant data and never a body field. An empty list means printing is off.
 */
export type AllowedNetworks = () => readonly Ipv4Network[];

/** Sends one ZPL job to a printer. The host wires the guarded sender of `@loomtiq/print`. */
export interface PrinterSender {
  send(job: PrinterJob): Promise<SendOutcome>;
}

/** One subject to print a label for, as its owning module names it. */
export interface LabelSubjectRef {
  readonly kind: LabelSubjectKind;
  readonly id: string;
}

/** What the owning module knows about a subject: enough to choose a layout and fill its fields. */
export interface LabelSubject extends LabelSubjectRef {
  readonly branchId: string;
  /** What a scan resolves: a unit's code, or a place's full path (ADR-0033 D6). */
  readonly code: string;
  /** The handling-unit type, which can have its own layout; null when the subject has none. */
  readonly handlingUnitTypeKey: string | null;
  /** The values the layout's fields read, such as the item name or the lot code. */
  readonly values: FieldValues;
}

/**
 * Every subject asked for, in one call (R23), read in the caller's transaction. A subject that is
 * unknown, of another tenant or of another branch than `branchId` is left out.
 */
export type LabelSubjects = (
  tx: AppDatabase,
  branchId: string,
  subjects: readonly LabelSubjectRef[],
) => Promise<readonly LabelSubject[]>;

/** The pack's label layouts, read by the host (topic `label-templates`). */
export type LabelTemplates = () => readonly LabelTemplateEntry[];

/** The pack's reasons for printing a label again, read by the host (topic `label-reprint-reasons`). */
export type ReprintReasons = () => readonly ReprintReasonEntry[];

/** The English words of each reprint reason, by code, resolved by the host at start. Optional: without it a reason's label is its code. */
export type ReprintReasonLabels = ReadonlyMap<string, string>;

/** The numbering series a labelling command issues codes from. */
export type IssuedSeries = 'pallet';

/**
 * Issues `count` new codes of a series for the branch's company, in the caller's transaction and in
 * series order, so a command that fails afterwards gives them back. The host wires `allocateBlock`
 * of `@loomtiq/numbering`; it refuses when the company has no such series (the host turns that into a coded write error).
 */
export interface IssueCodes {
  issue(
    tx: AppDatabase,
    request: { readonly branchId: string; readonly series: IssuedSeries },
    count: number,
  ): Promise<readonly string[]>;
}

/** User id to display name for the ids asked, in one call. The host wires it: the print log keeps only the actor's id. */
export type PersonNames = (
  tx: AppDatabase,
  userIds: readonly string[],
) => Promise<ReadonlyMap<string, string>>;

/** The host wires each port. */
export interface LabellingPorts {
  readonly allowedNetworks: AllowedNetworks;
  readonly issueCodes: IssueCodes;
  readonly labelSubjects: LabelSubjects;
  readonly labelTemplates: LabelTemplates;
  readonly personNames: PersonNames;
  readonly reprintReasons: ReprintReasons;
  readonly reprintReasonLabels?: ReprintReasonLabels;
  readonly sender: PrinterSender;
}
