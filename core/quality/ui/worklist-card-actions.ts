import { movableRequestStates, type WorklistRow } from '@loomtiq/contracts';

export type WorklistCardActionKind = 'start' | 'continue' | 'move' | 'decide' | 'assign';

export interface WorklistCardAction {
  kind: WorklistCardActionKind;
  /** At most one action of a card is primary. */
  primary: boolean;
}

export interface WorklistCardAccess {
  /** The user holds `quality.inspection.save`. */
  canInspect: boolean;
  /** The user holds `quality.inspection-move.save`. */
  canMove: boolean;
  /** The user may open the request to decide it. */
  canDecide: boolean;
  /** The user holds `quality.request.edit`. */
  canAssign?: boolean;
}

/**
 * The actions a card offers, in reading order: Start when ready, Continue in progress, Decide when
 * awaiting a decision. Start and Continue need the right to inspect.
 * Move needs a place to move from and is not offered for a request made of units.
 */
export function worklistCardActions(
  row: Pick<WorklistRow, 'state' | 'place' | 'unitCount'>,
  access: WorklistCardAccess,
): WorklistCardAction[] {
  const actions: WorklistCardAction[] = [];
  if (access.canInspect && row.state === 'ready') {
    actions.push({ kind: 'start', primary: true });
  }
  if (access.canInspect && row.state === 'in_progress') {
    actions.push({ kind: 'continue', primary: true });
  }
  const isMovable = movableRequestStates.some((state) => state === row.state);
  if (isMovable && access.canMove && row.place && row.unitCount === undefined) {
    actions.push({ kind: 'move', primary: false });
  }
  if (access.canDecide && row.state === 'awaiting_decision') {
    actions.push({ kind: 'decide', primary: true });
  }
  if (access.canAssign) {
    actions.push({ kind: 'assign', primary: false });
  }
  return actions;
}
