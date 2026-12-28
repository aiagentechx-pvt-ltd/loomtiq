// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import type { GateStopSummary, InboundBoardRow } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { InboundTable } from './inbound-table';
import { gateStopSamples, purchasingSample, stoppedAtGateSample } from './purchasing-sample';

afterEach(cleanup);

const expectedRow = purchasingSample.find((row) => row.stage === 'expected');
const [heldStop, turnedAwayStop] = gateStopSamples;
if (!expectedRow || !heldStop || !turnedAwayStop) {
  throw new Error('The samples have no expected row, held stop or turned-away stop.');
}

const baseRow: InboundBoardRow = expectedRow;

function renderRow(change: Partial<InboundBoardRow>, colorScheme: 'light' | 'dark' = 'light') {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'Asia/Dhaka',
      colorScheme,
      children: createElement(InboundTable, {
        rows: [{ ...baseRow, ...change }],
        onOpenRow: () => undefined,
      }),
    }),
  );
}

const STAGE_COLUMN = 6;

function stageText(): string | null | undefined {
  const row = screen.getAllByRole('row')[1];
  return row ? within(row).getAllByRole('cell')[STAGE_COLUMN]?.textContent : undefined;
}

describe('newest stop on the inbound board', () => {
  it('#2015 TC1 says why a vehicle is held and since when, on the branch clock', () => {
    renderRow({ gateStop: heldStop });

    expect(screen.getByText('Held at the gate: Papers missing, 8 Dec 2026, 15:40')).not.toBeNull();
  });

  it('#2015 TC2 says when a vehicle was turned away, and the stage stays Expected', () => {
    renderRow({ gateStop: turnedAwayStop });

    expect(stageText()).toBe('ExpectedTurned away: Seal broken, 8 Dec 2026, 15:40');
  });

  it.each<{ name: string; gateStop: GateStopSummary | null }>([
    { name: 'no stop', gateStop: null },
    { name: 'a vehicle that was let in', gateStop: { ...turnedAwayStop, status: 'let_in' } },
  ])('#2015 TC3 shows the stage alone for $name', ({ gateStop }) => {
    renderRow({ gateStop });

    expect(stageText()).toBe('Expected');
  });

  it('#2015 TC4 shows the code of a reason that has no words', () => {
    renderRow({ gateStop: { ...heldStop, reasonLabel: null } });

    expect(screen.getByText(/^Held at the gate: papers_missing/)).not.toBeNull();
  });

  it('#2015 TC5 shows the stop in any stage, because the server decides', () => {
    renderRow({ stage: 'unloading', gateStop: heldStop });

    expect(stageText()).toMatch(/^Unloading.*Held at the gate/);
  });

  it('#2015 TC6 the sample board has a held vehicle, a turned-away one and one not stopped', () => {
    expect(stoppedAtGateSample.map((row) => row.gateStop?.status)).toEqual([
      'held',
      'turned_away',
      undefined,
    ]);
  });

  it.each(['light', 'dark'] as const)('#2015 TC7 has no axe violations in %s', async (scheme) => {
    const { container } = renderRow({ gateStop: heldStop }, scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
