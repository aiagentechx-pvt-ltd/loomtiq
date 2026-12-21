// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import type { GatePassSheet } from '@loomtiq/contracts';
import { StatusChip } from '@loomtiq/ui/form';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { VerifiedPass } from './arrival-scan';
import { createGatePassSheet } from './gate-sample';
import { VerifiedCard } from './verified-card';
import { SealChip } from './visit-detail-fields';

const BRANCH_ZONE = 'Asia/Dhaka';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function verifiedOf(sheet: GatePassSheet): VerifiedPass {
  const { gatePass } = sheet;
  if (!gatePass) throw new Error('The sample sheet has no gate pass');
  const { expectedReceipt } = sheet;
  return {
    sheet,
    pass: gatePass,
    choice: {
      expectedReceiptId: expectedReceipt.id,
      expectedReceiptNumber: expectedReceipt.number ?? expectedReceipt.id,
      supplier: { code: expectedReceipt.supplier.code, name: expectedReceipt.supplier.name },
    },
  };
}

function renderCard(sheet: GatePassSheet, scheme: 'light' | 'dark' = 'light') {
  return render(
    createElement(UiKitProvider, {
      timeZone: BRANCH_ZONE,
      colorScheme: scheme,
      children: createElement(VerifiedCard, { verified: verifiedOf(sheet) }),
    }),
  );
}

/** Staff issued the pass, so the issuer reads as that person. */
function staffSheet(expectedArrivalDate: string): GatePassSheet {
  const sheet = createGatePassSheet(expectedArrivalDate);
  if (!sheet.gatePass) throw new Error('The sample sheet has no gate pass');
  const gatePass = {
    ...sheet.gatePass,
    issuedBy: { kind: 'buyer' as const, id: sheet.gatePass.issuedBy.id, name: 'Buyer One' },
  };
  return { ...sheet, gatePass };
}

describe('verified card', () => {
  it('#726 TC3 says a supplier pass was signed by the supplier portal', () => {
    renderCard(createGatePassSheet('2026-12-19'));
    const text = screen.getByRole('status').textContent;
    expect(text).toContain('Gate pass GP-00001 verified (signed by supplier portal)');
    expect(text).toContain('ER-7701 · First Supplier · 120 packages · TRK-4471 · expected');
  });

  it('#726 TC3 says a staff pass was issued by that person', () => {
    renderCard(staffSheet('2026-12-19'));
    expect(screen.getByRole('status').textContent).toContain('(issued by Buyer One)');
  });

  it.each([
    {
      name: 'the same day',
      expected: '2026-12-19',
      instant: '2026-12-18T18:30:00Z',
      chip: 'On time',
    },
    {
      name: 'the last minute of the day',
      expected: '2026-12-19',
      instant: '2026-12-19T17:59:00Z',
      chip: 'On time',
    },
    {
      name: 'an earlier day',
      expected: '2026-12-18',
      instant: '2026-12-18T18:30:00Z',
      chip: 'Late',
    },
    { name: 'a later day', expected: '2026-12-20', instant: '2026-12-19T17:59:00Z', chip: 'Early' },
  ])('#726 TC4 reads $chip for $name at the branch', ({ expected, instant, chip }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(instant));
    renderCard(createGatePassSheet(expected));
    expect(screen.getByText(chip)).not.toBeNull();
  });

  it('#726 TC8 draws the plate photo and RFID count chips neutral and not connected', () => {
    const reference = render(
      createElement(UiKitProvider, {
        timeZone: BRANCH_ZONE,
        colorScheme: 'light',
        children: createElement(StatusChip, { tone: 'neutral', children: 'Neutral reference' }),
      }),
    );
    const neutralClass = screen.getByText('Neutral reference').className;
    reference.unmount();
    renderCard(createGatePassSheet('2026-12-19'));
    for (const name of ['Plate photo: not connected', 'RFID count: not connected']) {
      expect(screen.getByText(name).className).toBe(neutralClass);
    }
    expect(screen.getByText(/guard's phone is not available/)).not.toBeNull();
  });

  it('#727 puts the seal chip between the plate photo and RFID count chips, each in its own list item', () => {
    render(
      createElement(UiKitProvider, {
        timeZone: BRANCH_ZONE,
        colorScheme: 'light',
        children: createElement(VerifiedCard, {
          verified: verifiedOf(createGatePassSheet('2026-12-19')),
          extraChips: createElement(SealChip, { typed: 'SL-1', passSealRef: 'SL-1' }),
        }),
      }),
    );
    const items = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(items).toEqual([
      'Plate photo: not connected',
      'Seal SL-1 matches',
      'RFID count: not connected',
    ]);
  });

  it.each(['light', 'dark'] as const)(
    '#727 has no axe violations with the seal chip in %s',
    async (scheme) => {
      const { container } = render(
        createElement(UiKitProvider, {
          timeZone: BRANCH_ZONE,
          colorScheme: scheme,
          children: createElement(VerifiedCard, {
            verified: verifiedOf(createGatePassSheet('2026-12-19')),
            extraChips: createElement(SealChip, { typed: 'SL-1', passSealRef: 'SL-9' }),
          }),
        }),
      );
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations).toEqual([]);
    },
  );

  it.each(['light', 'dark'] as const)('#726 TC10 has no axe violations in %s', async (scheme) => {
    const { container } = renderCard(createGatePassSheet('2026-12-19'), scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
