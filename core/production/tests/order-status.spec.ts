import { productionOrderErrors, productionOrderStatuses } from '@loomtiq/contracts';
import { judgeMove, judgePosting } from '../domain';

const APPROVE = 'production.order.approve';
const EDIT = 'production.order.edit';
const CANCEL = 'production.order.cancel';

/** Every move a person may make. A posting makes one more: `released` to `in_progress`. */
const allowedMoves = new Map([
  ['draft to released', APPROVE],
  ['draft to cancelled', CANCEL],
  ['released to cancelled', CANCEL],
  ['in_progress to completed', EDIT],
  ['completed to closed', APPROVE],
]);

const everyPair = productionOrderStatuses.flatMap((from) =>
  productionOrderStatuses.map((to) => ({ from, to })),
);

describe('the statuses of a production order', () => {
  it('#1498 TC1 releases a draft with the right to approve orders', () => {
    expect(judgeMove('draft', 'released')).toEqual({ kind: 'allowed', permission: APPROVE });
  });

  it.each(['issue', 'dispensing', 'output'] as const)(
    '#1498 TC2 starts a released order at its first %s, and not by hand',
    (posting) => {
      expect(judgePosting('released', posting)).toEqual({
        kind: 'allowed',
        statusAfter: 'in_progress',
      });
      expect(judgeMove('released', 'in_progress')).toMatchObject({ kind: 'refused' });
    },
  );

  it('#1498 TC3 completes with the right to edit orders and closes with the right to approve them', () => {
    expect(judgeMove('in_progress', 'completed')).toEqual({ kind: 'allowed', permission: EDIT });
    expect(judgeMove('completed', 'closed')).toEqual({ kind: 'allowed', permission: APPROVE });
  });

  it('#1498 TC4 cancels an order until something is posted against it', () => {
    expect(judgeMove('draft', 'cancelled')).toMatchObject({ kind: 'allowed' });
    expect(judgeMove('released', 'cancelled')).toMatchObject({ kind: 'allowed' });
    const issued = judgePosting('released', 'issue');
    const statusAfter = issued.kind === 'allowed' ? issued.statusAfter : null;
    expect(statusAfter && judgeMove(statusAfter, 'cancelled')).toEqual({
      kind: 'refused',
      refusal: productionOrderErrors.alreadyStarted,
      detail: 'in_progress to cancelled',
    });
  });

  it.each(everyPair)('#1498 TC5 allows $from to $to only if the table has it', ({ from, to }) => {
    const move = `${from} to ${to}`;
    const permission = allowedMoves.get(move);
    expect(judgeMove(from, to)).toMatchObject(
      permission === undefined
        ? { kind: 'refused', detail: move }
        : { kind: 'allowed', permission },
    );
  });

  it.each(['return', 'correction'] as const)(
    '#1498 TC6 takes a %s on a completed order, which stays completed',
    (posting) => {
      expect(judgePosting('completed', posting)).toEqual({
        kind: 'allowed',
        statusAfter: 'completed',
      });
    },
  );

  it.each(['issue', 'dispensing', 'output'] as const)(
    '#1498 TC6 refuses a new %s on a completed order',
    (posting) => {
      expect(judgePosting('completed', posting)).toEqual({
        kind: 'refused',
        refusal: productionOrderErrors.stepNotAllowed,
        detail: `${posting} on completed`,
      });
    },
  );

  it.each(['draft', 'closed', 'cancelled'] as const)(
    '#1498 takes no posting at all on a %s order',
    (status) => {
      for (const posting of ['issue', 'dispensing', 'output', 'return', 'correction'] as const) {
        expect(judgePosting(status, posting)).toMatchObject({ kind: 'refused' });
      }
    },
  );
});
