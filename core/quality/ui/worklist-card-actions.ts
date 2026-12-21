import { movableRequestStates, type WorklistRow } from '@loomtiq/contracts';

export type WorklistCardActionKind = 'start' | 'move' | 'decide';

export interface WorklistCardAction {
  kind: WorklistCardActionKind;
  /** At most one action of a card is primary. */
  primary: boolean;
}

export interface WorklistCardAccess {
  /** The user holds `quality.inspection-move.save`. */
  canMove: boolean;
  /** The user may open the request to decide it. */
  canDecide: boolean;
}

/**
 * The actions a card offers, in reading order. Start is always turned off: nothing records a
 * result yet. Move needs a place to move from and is not offered for a request made of units; In progress offers nothing.
 */
export function worklistCardActions(
  row: Pick<WorklistRow, 'state' | 'place' | 'unitCount'>,
  access: WorklistCardAccess,
): WorklistCardAction[] {
  const actions: WorklistCardAction[] = [];
  if (row.state === 'ready') {
    actions.push({ kind: 'start', primary: true });
  }
  const isMovable = movableRequestStates.some((state) => state === row.state);
  if (isMovable && access.canMove && row.place && row.unitCount === undefined) {
    actions.push({ kind: 'move', primary: false });
  }
  if (access.canDecide && (row.state === 'ready' || row.state === 'awaiting_decision')) {
    actions.push({ kind: 'decide', primary: row.state === 'awaiting_decision' });
  }
  return actions;
}
