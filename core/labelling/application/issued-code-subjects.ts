import { findIssuedCodes } from '../infra/print-job-repository';
import type { LabellingPorts, LabelSubject, LabelSubjects } from './ports';

const ISSUED_CODE = 'issued_code';

/**
 * The subjects port, with the issued codes read from this module's own log: no other module knows
 * a code before a receipt uses it, so the host's port is asked only for the other subjects.
 */
export function withIssuedCodes<Ports extends Pick<LabellingPorts, 'labelSubjects'>>(
  ports: Ports,
): Ports {
  const labelSubjects: LabelSubjects = async (tx, branchId, refs) => {
    const issuedIds = refs.filter((ref) => ref.kind === ISSUED_CODE).map((ref) => ref.id);
    const otherRefs = refs.filter((ref) => ref.kind !== ISSUED_CODE);
    const others = otherRefs.length > 0 ? await ports.labelSubjects(tx, branchId, otherRefs) : [];
    if (issuedIds.length === 0) {
      return others;
    }
    const issued = await findIssuedCodes(tx, { branchId, subjectIds: issuedIds });
    const subjects = issued.map(({ id, code }): LabelSubject => ({
      kind: ISSUED_CODE,
      id,
      branchId,
      code,
      handlingUnitTypeKey: null,
      values: {},
    }));
    return [...others, ...subjects];
  };
  return { ...ports, labelSubjects };
}
