import { findUserNames } from '@loomtiq/access';
import { readHandlingUnitCodes, readLocationsByIds } from '@loomtiq/inventory';
import type {
  IssueCodes,
  LabellingPorts,
  LabelSubject,
  LabelSubjects,
  LabelSubjectRef,
  PrinterSender,
} from '@loomtiq/labelling';
import { allocateBlock, NumberingError } from '@loomtiq/numbering';
import { companyIdOfBranch } from '@loomtiq/org';
import { createGuardedSender, parseNetworks } from '@loomtiq/print';
import { readDeclaredPackageSubjects, type PurchasingPorts } from '@loomtiq/purchasing';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { DEFAULT_EDITION, type Edition } from './edition';
import { loadLabelTemplates, loadReprintReasonLabels, loadReprintReasons } from './pack-source';

export interface LabellingHostInput {
  /** The deployment's `PRINT_ALLOWED_NETWORKS`. Empty or left out: printing is off. */
  readonly allowedNetworks?: string;
  /** A test passes a fake; otherwise the guarded sender of `@loomtiq/print` opens the socket. */
  readonly sender?: PrinterSender;
  /** The edition the host runs. Left out, the default one. */
  readonly edition?: Edition;
}

function idsOfKind(subjects: readonly LabelSubjectRef[], kind: LabelSubjectRef['kind']): string[] {
  return subjects.filter((subject) => subject.kind === kind).map((subject) => subject.id);
}

/**
 * Handling units, places and declared packages, each in one read in the caller's transaction (one
 * per kind, never one per subject). A unit is read by code only, never with its contents. An id
 * the owning module does not give back is left out, and so is one of another branch. An
 * `issued_code` is read by labelling itself.
 */
function labelSubjects(purchasing: Pick<PurchasingPorts, 'lookupItems'>): LabelSubjects {
  return async (tx, branchId, subjects) => {
    const units = await readHandlingUnitCodes(tx, {
      handlingUnitIds: idsOfKind(subjects, 'handling_unit'),
      branchIds: [branchId],
    });
    const places = await readLocationsByIds(tx, idsOfKind(subjects, 'place'));
    const packages = await readDeclaredPackageSubjects(
      tx,
      idsOfKind(subjects, 'declared_package'),
      purchasing,
    );
    const found: LabelSubject[] = [
      ...units.map((unit): LabelSubject => ({
        kind: 'handling_unit',
        id: unit.id,
        branchId: unit.branchId,
        code: unit.code,
        handlingUnitTypeKey: unit.typeKey,
        values: {},
      })),
      // A scan finds a place by its full path, because a bin code is unique only under its parent.
      ...places.map((place): LabelSubject => ({
        kind: 'place',
        id: place.id,
        branchId: place.branchId,
        code: place.path,
        handlingUnitTypeKey: null,
        values: { name: place.name },
      })),
      ...packages.map((stored): LabelSubject => ({
        kind: 'declared_package',
        id: stored.id,
        branchId: stored.branchId,
        code: stored.packageCode,
        handlingUnitTypeKey: stored.typeKey,
        values: {
          itemName: stored.itemName,
          supplierLabel: stored.label,
          quantity: `${stored.quantity.value} ${stored.quantity.unit}`,
          ...(stored.lotCode === null ? {} : { lotCode: stored.lotCode }),
        },
      })),
    ];
    return found.filter((subject) => subject.branchId === branchId);
  };
}

const NO_NUMBER_SERIES = 'The company has no number series for this document type.';

/**
 * Codes come from the branch's company series (the series name is the numbering document type), in
 * the caller's transaction, so a failed print gives them back. A company with no such series is a
 * refusal that names the type, not a server error.
 */
const issueCodes: IssueCodes = {
  issue: async (tx, { branchId, series }, count) => {
    const companyId = await companyIdOfBranch(tx, branchId);
    try {
      const numbers = await allocateBlock(tx, { companyId, documentType: series }, {}, count);
      return numbers.map(({ number }) => number);
    } catch (error) {
      if (error instanceof NumberingError && error.code === 'series_not_found') {
        throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
          fields: [{ field: 'series', message: `${NO_NUMBER_SERIES} (${series})` }],
        });
      }
      throw error;
    }
  },
};

/** Labelling's ports: the subjects from inventory and purchasing, the guarded sender and the pack's words. */
export function labellingPorts(
  input: LabellingHostInput,
  purchasing: Pick<PurchasingPorts, 'lookupItems'>,
): LabellingPorts {
  const networks = parseNetworks(input.allowedNetworks ?? '');
  const packRoot = (input.edition ?? DEFAULT_EDITION).industry.root;
  const templates = loadLabelTemplates(packRoot);
  const reasons = loadReprintReasons(packRoot);
  const reasonLabels = loadReprintReasonLabels(packRoot);
  return {
    allowedNetworks: () => networks,
    issueCodes,
    labelSubjects: labelSubjects(purchasing),
    labelTemplates: () => templates,
    personNames: findUserNames,
    reprintReasons: () => reasons,
    reprintReasonLabels: reasonLabels,
    sender: input.sender ?? createGuardedSender({ allowedNetworks: networks }),
  };
}
