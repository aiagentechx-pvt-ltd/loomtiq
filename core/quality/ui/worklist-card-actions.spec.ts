import { describe, expect, it } from 'vitest';
import type { WorklistRow } from '@loomtiq/contracts';
import { inspectionPlacesSample } from './quality-sample';
import { worklistCardActions, type WorklistCardActionKind } from './worklist-card-actions';

const place = inspectionPlacesSample[0] ?? null;

function kindsOf(
  state: WorklistRow['state'],
  options: { canMove: boolean; canDecide: boolean; hasPlace: boolean },
): WorklistCardActionKind[] {
  const row = { state, place: options.hasPlace ? place : null };
  return worklistCardActions(row, { ...options, canInspect: true }).map((action) => action.kind);
}

describe('worklist card actions', () => {
  it.each([
    { state: 'requested', canMove: false, canDecide: false, hasPlace: true, expected: [] },
    { state: 'requested', canMove: true, canDecide: false, hasPlace: true, expected: ['move'] },
    { state: 'requested', canMove: true, canDecide: false, hasPlace: false, expected: [] },
    { state: 'requested', canMove: true, canDecide: true, hasPlace: true, expected: ['move'] },
    { state: 'ready', canMove: false, canDecide: false, hasPlace: true, expected: ['start'] },
    {
      state: 'ready',
      canMove: true,
      canDecide: false,
      hasPlace: true,
      expected: ['start', 'move'],
    },
    { state: 'ready', canMove: true, canDecide: false, hasPlace: false, expected: ['start'] },
    { state: 'ready', canMove: false, canDecide: true, hasPlace: true, expected: ['start'] },
    {
      state: 'ready',
      canMove: true,
      canDecide: true,
      hasPlace: true,
      expected: ['start', 'move'],
    },
    {
      state: 'in_progress',
      canMove: true,
      canDecide: true,
      hasPlace: true,
      expected: ['continue'],
    },
    { state: 'awaiting_decision', canMove: true, canDecide: false, hasPlace: true, expected: [] },
    {
      state: 'awaiting_decision',
      canMove: true,
      canDecide: true,
      hasPlace: true,
      expected: ['decide'],
    },
    {
      state: 'awaiting_decision',
      canMove: false,
      canDecide: true,
      hasPlace: false,
      expected: ['decide'],
    },
  ] as const)(
    'INS-U4 TC1 a $state card with canMove $canMove, canDecide $canDecide, place $hasPlace offers $expected',
    ({ expected, ...options }) => {
      expect(kindsOf(options.state, options)).toEqual(expected);
    },
  );

  it.each(['requested', 'ready'] as const)(
    'QUA-U5 TC2 offers a %s card made of units no Move, and Move without a unit count',
    (state) => {
      const access = { canMove: true, canDecide: false, canInspect: true };
      const kinds = (row: Parameters<typeof worklistCardActions>[0]) =>
        worklistCardActions(row, access).map((action) => action.kind);

      expect(kinds({ state, place, unitCount: 3 })).not.toContain('move');
      expect(kinds({ state, place })).toContain('move');
    },
  );

  it('#956 TC1 offers Decide only on an awaiting-decision card, and leads with it there', () => {
    const access = { canMove: true, canDecide: true, canInspect: true };

    const ready = worklistCardActions({ state: 'ready', place }, access);
    const awaiting = worklistCardActions({ state: 'awaiting_decision', place }, access);

    expect(ready.map((action) => action.kind)).not.toContain('decide');
    expect(ready.filter((action) => action.primary).map((action) => action.kind)).toEqual([
      'start',
    ]);
    expect(awaiting).toEqual([{ kind: 'decide', primary: true }]);
  });

  it.each(['ready', 'in_progress'] as const)(
    '#956 TC1 offers a %s card no Start or Continue without the right to inspect',
    (state) => {
      const access = { canMove: true, canDecide: true, canInspect: false };

      const kinds = worklistCardActions({ state, place }, access).map((action) => action.kind);

      expect(kinds).not.toContain('start');
      expect(kinds).not.toContain('continue');
    },
  );

  it('#956 TC1 offers Start on a ready card and Continue on an in-progress card with the right', () => {
    const access = { canMove: false, canDecide: false, canInspect: true };

    expect(worklistCardActions({ state: 'ready' }, access)).toEqual([
      { kind: 'start', primary: true },
    ]);
    expect(worklistCardActions({ state: 'in_progress' }, access)).toEqual([
      { kind: 'continue', primary: true },
    ]);
  });

  it('#1821 TC2 offers Assign only with the permission to give a request', () => {
    const without = { canMove: false, canDecide: false, canInspect: false };
    const withAssign = { ...without, canAssign: true };

    expect(worklistCardActions({ state: 'requested', place }, without)).toEqual([]);
    expect(worklistCardActions({ state: 'requested', place }, withAssign)).toEqual([
      { kind: 'assign', primary: false },
    ]);
  });
});
