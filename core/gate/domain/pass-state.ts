import type { GatePassState } from '@loomtiq/contracts';

/** What decides where the vehicle of a gate pass is. */
export interface PassFacts {
  readonly issuedAt: Date;
  readonly isCancelled: boolean;
  /** When a dispatch went through the gate. Null for an inbound pass. */
  readonly leftAt: Date | null;
  /** The newest visit of the pass's expected receipt. */
  readonly visit: { readonly gateInAt: Date; readonly gateOutAt: Date | null } | undefined;
}

export interface PassWhereabouts {
  readonly state: GatePassState;
  readonly gateInAt: Date | null;
  readonly gateOutAt: Date | null;
}

/** A delivery in parts can have had a vehicle here that left before this pass was issued. */
function visitOfPass({ visit, issuedAt }: PassFacts): PassFacts['visit'] {
  const hadLeftBefore = visit?.gateOutAt != null && visit.gateOutAt < issuedAt;
  return hadLeftBefore ? undefined : visit;
}

/** Where the vehicle is. A gate-in outweighs a cancelled pass: that vehicle did come in. */
export function passWhereabouts(pass: PassFacts): PassWhereabouts {
  const visit = visitOfPass(pass);
  const gateInAt = visit?.gateInAt ?? null;
  const gateOutAt = visit?.gateOutAt ?? pass.leftAt;
  if (gateOutAt !== null) {
    return { state: 'left', gateInAt, gateOutAt };
  }
  if (gateInAt !== null) {
    return { state: 'on_site', gateInAt, gateOutAt };
  }
  return { state: pass.isCancelled ? 'cancelled' : 'issued', gateInAt, gateOutAt };
}
